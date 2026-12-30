/**
 * Support Assistance (Kunal 2026-12-30, ADR 0077).
 *
 * - Chat: every member has one conversation with the SampCode support team. The support team is the
 *   administrators of the organization that runs the installation (platformOperator) and the super admin;
 *   they read and answer every organization's conversations in the Support inbox. Unread counts on both
 *   sides; the studio polls.
 * - Tickets: saved first (number SC-<year>-<6 digits>, status, attachments in the file store), then emailed
 *   to support@sampledge.com with every detail and the attachments, reply-to = the address the member gave.
 *   The mail server is the operator organization's Settings > Email server, or SampCode's shared server
 *   (super admin > Integrations); nothing comes from environment variables. Without a mail server the ticket
 *   is still saved (emailState NOT_CONFIGURED) and the support team sees it in the inbox; the email can be
 *   sent again from there.
 *
 * Text is plain (never HTML), stripped of control characters and limited in length. Emails and logs never
 * carry secrets: no tokens, keys or passwords are read here.
 */
import { randomBytes } from 'node:crypto';
import { z } from 'zod';
import { Prisma } from '@zapx/db';
import { type PrismaService } from '../common/prisma.service';
import { type AuditService } from '../common/audit.service';
import { type FileStore } from '../jobs/file-store';
import { type IntegrationSettingsService } from '../platform/integration-settings.service';
import { type EmailSettingsService } from '../notifications/email-settings.service';
import { EmailError, type EmailAttachment } from '../distribution/mailer';
import { parseBody } from '../common/validation';
import { config } from '../config';
import { Logger } from '../http/logger';
import type { AuthUser } from '../auth/auth.types';
import {
  BadRequestException,
  ForbiddenException,
  NotFoundException,
  PayloadTooLargeException,
  TooManyRequestsException,
} from '../http/errors';
import { ACCEPTED_TEXT, MAX_FILE_MB, MAX_FILES, MAX_TOTAL_MB, safeFileName, sniffAttachment } from './support-files';

/** Where tickets are emailed. */
export const SUPPORT_EMAIL = 'support@sampledge.com';
/** What the member is told after raising a ticket. */
export const RESPONSE_PROMISE = 'Our support team will connect with you within 24 to 48 hours with a resolution.';

export const PRIORITIES = ['LOW', 'MEDIUM', 'HIGH', 'URGENT'] as const;
export const TICKET_STATUSES = ['OPEN', 'IN_PROGRESS', 'RESOLVED', 'CLOSED'] as const;
export const CHAT_STATUSES = ['OPEN', 'RESOLVED'] as const;
const PRIORITY_LABEL: Record<(typeof PRIORITIES)[number], string> = { LOW: 'Low', MEDIUM: 'Medium', HIGH: 'High', URGENT: 'Urgent' };

/** Messages a member may send in a minute, and tickets in an hour (on top of the per-address route limits). */
const MAX_TICKETS_PER_HOUR = 10;
const MAX_MESSAGE = 2000;
const MAX_DETAILS = 5000;
const MAX_SUBJECT = 150;

/**
 * Plain text from a member: Windows line breaks made \n, control characters (other than \n and \t) and
 * invisible direction marks removed, at most 3 empty lines in a row, trimmed. `oneLine` also turns line
 * breaks into spaces (subjects end up in an email header).
 */
export function cleanText(value: string, oneLine = false): string {
  let s = value.normalize('NFC').replace(/\r\n?/g, '\n');
  // eslint-disable-next-line no-control-regex
  s = s.replace(/[\u0000-\u0008\u000B-\u001F\u007F\u200B-\u200F\u202A-\u202E\u2066-\u2069]/g, '');
  s = oneLine ? s.replace(/\s+/g, ' ') : s.replace(/\n{4,}/g, '\n\n\n');
  return s.trim();
}

const text = (max: number, oneLine = false) =>
  z
    .string()
    .transform((v) => cleanText(v, oneLine))
    .pipe(z.string().min(1, 'Required').max(max, `At most ${max} characters`));

const messageInput = z.object({ body: text(MAX_MESSAGE) });

export const ticketInput = z.object({
  subject: text(MAX_SUBJECT, true).pipe(z.string().min(5, 'Write a subject of at least 5 characters')),
  details: text(MAX_DETAILS).pipe(z.string().min(20, 'Describe the problem in at least 20 characters')),
  email: z
    .string()
    .transform((v) => v.trim().toLowerCase())
    .pipe(z.email('Enter a valid email address').max(200)),
  phone: z
    .string()
    .optional()
    .transform((v) => (v ?? '').trim())
    .pipe(z.union([z.literal(''), z.string().regex(/^\+?[0-9][0-9 ()-]{5,22}$/, 'Enter a valid phone number, such as +91 98765 43210')])),
  priority: z.enum(PRIORITIES, 'Choose a priority: Low, Medium, High or Urgent'),
});

const ticketUpdate = z.object({ status: z.enum(TICKET_STATUSES) });
const chatUpdate = z.object({ status: z.enum(CHAT_STATUSES) });

interface UploadedFile {
  originalname: string;
  size: number;
  buffer: Buffer;
}

interface StoredAttachment {
  id: string;
  name: string;
  contentType: string;
  size: number;
  storageKey: string;
}

const readAttachments = (raw: unknown): StoredAttachment[] => (Array.isArray(raw) ? (raw as StoredAttachment[]) : []);

type Ticket = Prisma.SupportTicketGetPayload<object>;

export class SupportService {
  private readonly log = new Logger('Support');

  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
    private readonly store: FileStore,
    private readonly integrations: IntegrationSettingsService,
    private readonly email: EmailSettingsService,
  ) {}

  // ---- Who is who -----------------------------------------------------------------------------

  /** Support is used by signed-in members, never with an API key. */
  private static human(user: AuthUser): AuthUser {
    if (user.apiKeyId) throw new ForbiddenException('API keys cannot use Support Assistance. Sign in to the studio.');
    return user;
  }

  /** The SampCode support team: administrators of the operator organization, and the super admin. */
  async isAgent(user: AuthUser): Promise<boolean> {
    if (user.apiKeyId) return false;
    if (user.superAdmin) return true;
    return user.role === 'ADMIN' && (await this.integrations.isOperator(user.tenantId));
  }

  private async agent(user: AuthUser): Promise<AuthUser> {
    SupportService.human(user);
    if (!(await this.isAgent(user))) throw new ForbiddenException('Only the SampCode support team can open the support inbox.');
    return user;
  }

  private async agents(): Promise<Array<{ id: string; tenantId: string }>> {
    const operator = await this.prisma.tenant.findFirst({ where: { platformOperator: true }, select: { id: true } });
    return this.prisma.user.findMany({
      where: {
        disabledAt: null,
        OR: [{ superAdmin: true }, ...(operator ? [{ tenantId: operator.id, role: 'ADMIN' as const }] : [])],
      },
      select: { id: true, tenantId: true },
      take: 50,
    });
  }

  private async notify(users: Array<{ id: string; tenantId: string }>, title: string, body: string, link: string) {
    if (!users.length) return;
    await this.prisma.notification.createMany({
      data: users.map((u) => ({ tenantId: u.tenantId, userId: u.id, title: title.slice(0, 200), body: body.slice(0, 1000), link })),
    });
  }

  // ---- Overview -------------------------------------------------------------------------------

  /** Unread counts for the menu badge, whether email works for tickets, and whether this member is on the support team. */
  async summary(user: AuthUser) {
    SupportService.human(user);
    const [conv, agent] = await Promise.all([
      this.prisma.supportConversation.findUnique({ where: { userId: user.id }, select: { unreadForUser: true } }),
      this.isAgent(user),
    ]);
    let inbox = 0;
    let newTickets = 0;
    if (agent) {
      const [chats, tickets] = await Promise.all([
        this.prisma.supportConversation.aggregate({ _sum: { unreadForSupport: true } }),
        this.prisma.supportTicket.count({ where: { status: 'OPEN' } }),
      ]);
      inbox = chats._sum.unreadForSupport ?? 0;
      newTickets = tickets;
    }
    return { unread: conv?.unreadForUser ?? 0, agent, inbox, openTickets: newTickets };
  }

  /** Whether a ticket can be emailed now, and the reason when not (shown on the ticket form). */
  async emailStatus(user: AuthUser) {
    SupportService.human(user);
    try {
      await this.sender();
      return { ready: true, to: SUPPORT_EMAIL, message: null };
    } catch (e) {
      return {
        ready: false,
        to: SUPPORT_EMAIL,
        message: e instanceof EmailError ? e.message : 'The mail server is not set up yet.',
      };
    }
  }

  // ---- Chat (member side) ---------------------------------------------------------------------

  private messageView(m: { id: string; authorName: string; fromSupport: boolean; body: string; createdAt: Date }) {
    return { id: m.id, authorName: m.authorName, fromSupport: m.fromSupport, body: m.body, createdAt: m.createdAt };
  }

  private async messages(conversationId: string) {
    const rows = await this.prisma.supportMessage.findMany({
      where: { conversationId },
      orderBy: { createdAt: 'desc' },
      take: 200,
    });
    return rows.reverse().map((m) => this.messageView(m));
  }

  /** The member's conversation (empty before the first message). Opening it marks support's replies as read. */
  async myChat(user: AuthUser) {
    SupportService.human(user);
    const conv = await this.prisma.supportConversation.findUnique({ where: { userId: user.id } });
    if (!conv) return { conversation: null, messages: [] };
    if (conv.unreadForUser)
      await this.prisma.supportConversation.update({ where: { id: conv.id }, data: { unreadForUser: 0, userReadAt: new Date() } });
    return {
      conversation: { id: conv.id, status: conv.status, lastMessageAt: conv.lastMessageAt, supportReadAt: conv.supportReadAt },
      messages: await this.messages(conv.id),
    };
  }

  async sendMine(user: AuthUser, body: unknown) {
    SupportService.human(user);
    const { body: textBody } = parseBody(messageInput, body);
    const me = await this.prisma.user.findUniqueOrThrow({ where: { id: user.id }, select: { name: true } });
    const now = new Date();
    const existing = await this.prisma.supportConversation.findUnique({ where: { userId: user.id } });
    const conv = existing
      ? await this.prisma.supportConversation.update({
          where: { id: existing.id },
          data: { status: 'OPEN', lastMessageAt: now, unreadForSupport: { increment: 1 }, unreadForUser: 0, userReadAt: now },
        })
      : await this.createConversation(user, now);
    const m = await this.prisma.supportMessage.create({
      data: {
        conversationId: conv.id,
        tenantId: user.tenantId,
        authorId: user.id,
        authorName: me.name,
        fromSupport: false,
        body: textBody,
      },
    });
    // The support team hears about a conversation once, when it gets its first unread message.
    if (conv.unreadForSupport === 1) {
      const org = await this.prisma.tenant.findUnique({ where: { id: user.tenantId }, select: { name: true } });
      await this.notify(
        await this.agents(),
        `Support chat: ${me.name} (${org?.name ?? 'organization'})`,
        textBody.slice(0, 300),
        `/support?tab=inbox&chat=${conv.id}`,
      );
    }
    return this.messageView(m);
  }

  private async createConversation(user: AuthUser, now: Date) {
    try {
      return await this.prisma.supportConversation.create({
        data: { tenantId: user.tenantId, userId: user.id, lastMessageAt: now, userReadAt: now, unreadForSupport: 1 },
      });
    } catch (e) {
      // Two first messages at the same moment: the other one created it.
      if (!(e instanceof Prisma.PrismaClientKnownRequestError && e.code === 'P2002')) throw e;
      return this.prisma.supportConversation.update({
        where: { userId: user.id },
        data: { status: 'OPEN', lastMessageAt: now, unreadForSupport: { increment: 1 } },
      });
    }
  }

  // ---- Chat (support side) --------------------------------------------------------------------

  async inboxChats(user: AuthUser) {
    await this.agent(user);
    const convs = await this.prisma.supportConversation.findMany({ orderBy: { lastMessageAt: 'desc' }, take: 200 });
    const [users, tenants, last] = await Promise.all([
      this.prisma.user.findMany({
        where: { id: { in: convs.map((c) => c.userId) } },
        select: { id: true, name: true, email: true, role: true },
      }),
      this.prisma.tenant.findMany({ where: { id: { in: [...new Set(convs.map((c) => c.tenantId))] } }, select: { id: true, name: true } }),
      Promise.all(
        convs.map((c) =>
          this.prisma.supportMessage.findFirst({
            where: { conversationId: c.id },
            orderBy: { createdAt: 'desc' },
            select: { body: true, fromSupport: true },
          }),
        ),
      ),
    ]);
    const userById = new Map(users.map((u) => [u.id, u]));
    const orgById = new Map(tenants.map((t) => [t.id, t.name]));
    return convs.map((c, i) => ({
      id: c.id,
      status: c.status,
      member: userById.get(c.userId) ?? { id: c.userId, name: 'Removed member', email: '', role: '' },
      organization: orgById.get(c.tenantId) ?? '',
      lastMessageAt: c.lastMessageAt,
      lastMessage: last[i] ? { body: last[i]!.body.slice(0, 140), fromSupport: last[i]!.fromSupport } : null,
      unread: c.unreadForSupport,
    }));
  }

  private async conversation(id: string) {
    const conv = /^[a-z0-9]{10,40}$/.test(id) ? await this.prisma.supportConversation.findUnique({ where: { id } }) : null;
    if (!conv) throw new NotFoundException('Conversation not found');
    return conv;
  }

  async inboxChat(user: AuthUser, id: string) {
    await this.agent(user);
    let conv = await this.conversation(id);
    if (conv.unreadForSupport)
      conv = await this.prisma.supportConversation.update({ where: { id }, data: { unreadForSupport: 0, supportReadAt: new Date() } });
    const [member, org] = await Promise.all([
      this.prisma.user.findUnique({ where: { id: conv.userId }, select: { id: true, name: true, email: true, role: true } }),
      this.prisma.tenant.findUnique({ where: { id: conv.tenantId }, select: { name: true } }),
    ]);
    return {
      conversation: { id: conv.id, status: conv.status, lastMessageAt: conv.lastMessageAt, userReadAt: conv.userReadAt },
      member,
      organization: org?.name ?? '',
      messages: await this.messages(conv.id),
    };
  }

  async reply(user: AuthUser, id: string, body: unknown) {
    await this.agent(user);
    const { body: textBody } = parseBody(messageInput, body);
    const conv = await this.conversation(id);
    const me = await this.prisma.user.findUniqueOrThrow({ where: { id: user.id }, select: { name: true } });
    const now = new Date();
    const m = await this.prisma.supportMessage.create({
      data: {
        conversationId: conv.id,
        tenantId: conv.tenantId,
        authorId: user.id,
        authorName: `${me.name} (SampCode support)`,
        fromSupport: true,
        body: textBody,
      },
    });
    const updated = await this.prisma.supportConversation.update({
      where: { id: conv.id },
      data: { lastMessageAt: now, unreadForUser: { increment: 1 }, unreadForSupport: 0, supportReadAt: now },
    });
    if (updated.unreadForUser === 1)
      await this.notify([{ id: conv.userId, tenantId: conv.tenantId }], 'Support replied', textBody.slice(0, 300), '/support?tab=chat');
    await this.audit.record(user, 'support.chat_reply', 'support_conversation', conv.id, { tenantId: conv.tenantId });
    return this.messageView(m);
  }

  async setChatStatus(user: AuthUser, id: string, body: unknown) {
    await this.agent(user);
    const { status } = parseBody(chatUpdate, body);
    await this.conversation(id);
    await this.prisma.supportConversation.update({ where: { id }, data: { status } });
    await this.audit.record(user, 'support.chat_status', 'support_conversation', id, { status });
    return { id, status };
  }

  // ---- Tickets --------------------------------------------------------------------------------

  private ticketView(t: Ticket, extra: Record<string, unknown> = {}) {
    return {
      id: t.id,
      number: t.number,
      subject: t.subject,
      details: t.details,
      email: t.email,
      phone: t.phone,
      priority: t.priority,
      status: t.status,
      attachments: readAttachments(t.attachments).map((a) => ({ id: a.id, name: a.name, contentType: a.contentType, size: a.size })),
      emailState: t.emailState,
      emailError: t.emailError,
      emailedAt: t.emailedAt,
      createdAt: t.createdAt,
      updatedAt: t.updatedAt,
      ...extra,
    };
  }

  private checkFiles(files: UploadedFile[]): Array<{ name: string; contentType: string; data: Buffer }> {
    if (files.length > MAX_FILES) throw new BadRequestException(`Attach at most ${MAX_FILES} files.`);
    let total = 0;
    return files.map((f) => {
      const name = safeFileName(f.originalname || 'file');
      if (f.buffer.length > MAX_FILE_MB * 1024 * 1024)
        throw new PayloadTooLargeException(`"${name}" is larger than ${MAX_FILE_MB} MB. Attach a smaller file.`);
      total += f.buffer.length;
      if (total > MAX_TOTAL_MB * 1024 * 1024) throw new PayloadTooLargeException(`All files together can be up to ${MAX_TOTAL_MB} MB.`);
      const contentType = sniffAttachment(name, f.buffer);
      if (!contentType) throw new BadRequestException(`"${name}" cannot be attached. Attach ${ACCEPTED_TEXT}.`);
      return { name, contentType, data: f.buffer };
    });
  }

  private async nextNumber(year: number) {
    const prefix = `SC-${year}-`;
    const last = await this.prisma.supportTicket.findFirst({
      where: { number: { startsWith: prefix } },
      orderBy: { number: 'desc' },
      select: { number: true },
    });
    const n = last ? Number(last.number.slice(prefix.length)) + 1 : 1;
    return `${prefix}${String(n).padStart(6, '0')}`;
  }

  async createTicket(user: AuthUser, body: unknown, files: UploadedFile[] = []) {
    SupportService.human(user);
    const input = parseBody(ticketInput, body);
    const checked = this.checkFiles(files);
    const recent = await this.prisma.supportTicket.count({
      where: { userId: user.id, createdAt: { gte: new Date(Date.now() - 60 * 60 * 1000) } },
    });
    if (recent >= MAX_TICKETS_PER_HOUR)
      throw new TooManyRequestsException('You raised many tickets in the last hour. Please wait, or add details in the support chat.');

    const attachments: StoredAttachment[] = [];
    for (const f of checked) {
      const id = randomBytes(12).toString('base64url');
      const storageKey = `${user.tenantId}/support/${id}`;
      await this.store.put(storageKey, f.data, f.contentType);
      attachments.push({ id, name: f.name, contentType: f.contentType, size: f.data.length, storageKey });
    }

    let ticket: Ticket | null = null;
    for (let attempt = 0; !ticket; attempt++) {
      try {
        ticket = await this.prisma.supportTicket.create({
          data: {
            number: await this.nextNumber(new Date().getUTCFullYear()),
            tenantId: user.tenantId,
            userId: user.id,
            subject: input.subject,
            details: input.details,
            email: input.email,
            phone: input.phone || null,
            priority: input.priority,
            attachments: attachments as unknown as Prisma.InputJsonValue,
          },
        });
      } catch (e) {
        // Two tickets got the same number at the same moment: take the next one.
        if (!(e instanceof Prisma.PrismaClientKnownRequestError && e.code === 'P2002') || attempt >= 5) throw e;
      }
    }
    await this.audit.record(user, 'support.ticket_create', 'support_ticket', ticket.id, {
      number: ticket.number,
      priority: ticket.priority,
      attachments: attachments.length,
    });
    const sent = await this.sendTicketEmail(ticket, checked);
    const org = await this.prisma.tenant.findUnique({ where: { id: user.tenantId }, select: { name: true } });
    await this.notify(
      await this.agents(),
      `New ${PRIORITY_LABEL[ticket.priority as keyof typeof PRIORITY_LABEL].toLowerCase()} priority ticket ${ticket.number}`,
      `${ticket.subject} (${org?.name ?? 'organization'})`,
      `/support?tab=inbox&ticket=${ticket.id}`,
    );
    return this.ticketView(sent, { message: RESPONSE_PROMISE });
  }

  async myTickets(user: AuthUser) {
    SupportService.human(user);
    const rows = await this.prisma.supportTicket.findMany({ where: { userId: user.id }, orderBy: { createdAt: 'desc' }, take: 100 });
    return rows.map((t) => this.ticketView(t));
  }

  async inboxTickets(user: AuthUser) {
    await this.agent(user);
    const rows = await this.prisma.supportTicket.findMany({ orderBy: { createdAt: 'desc' }, take: 300 });
    const [users, tenants] = await Promise.all([
      this.prisma.user.findMany({ where: { id: { in: [...new Set(rows.map((t) => t.userId))] } }, select: { id: true, name: true } }),
      this.prisma.tenant.findMany({ where: { id: { in: [...new Set(rows.map((t) => t.tenantId))] } }, select: { id: true, name: true } }),
    ]);
    const userById = new Map(users.map((u) => [u.id, u.name]));
    const orgById = new Map(tenants.map((t) => [t.id, t.name]));
    return rows.map((t) =>
      this.ticketView(t, { member: userById.get(t.userId) ?? 'Removed member', organization: orgById.get(t.tenantId) ?? '' }),
    );
  }

  private async ticket(id: string) {
    const t = /^[a-z0-9]{10,40}$/.test(id) ? await this.prisma.supportTicket.findUnique({ where: { id } }) : null;
    if (!t) throw new NotFoundException('Ticket not found');
    return t;
  }

  async setTicketStatus(user: AuthUser, id: string, body: unknown) {
    await this.agent(user);
    const { status } = parseBody(ticketUpdate, body);
    const t = await this.ticket(id);
    const updated = await this.prisma.supportTicket.update({ where: { id }, data: { status } });
    await this.audit.record(user, 'support.ticket_status', 'support_ticket', id, { number: t.number, from: t.status, to: status });
    if (status !== t.status)
      await this.notify(
        [{ id: t.userId, tenantId: t.tenantId }],
        `Ticket ${t.number}: ${status.replace('_', ' ').toLowerCase()}`,
        t.subject,
        '/support?tab=tickets',
      );
    return this.ticketView(updated);
  }

  /** The support team sends a ticket's email again (after the mail server was set up or failed). */
  async resendTicket(user: AuthUser, id: string) {
    await this.agent(user);
    const t = await this.ticket(id);
    const files = await Promise.all(
      readAttachments(t.attachments).map(async (a) => ({
        name: a.name,
        contentType: a.contentType,
        data: await this.store.get(a.storageKey),
      })),
    );
    const sent = await this.sendTicketEmail(t, files);
    await this.audit.record(user, 'support.ticket_resend', 'support_ticket', id, { number: t.number, emailState: sent.emailState });
    return this.ticketView(sent);
  }

  /** An attachment of a ticket, for the member who raised it or the support team. */
  async attachment(user: AuthUser, ticketId: string, fileId: string) {
    SupportService.human(user);
    const t = await this.ticket(ticketId);
    if (t.userId !== user.id && !(await this.isAgent(user))) throw new NotFoundException('Ticket not found');
    const a = readAttachments(t.attachments).find((x) => x.id === fileId);
    if (!a) throw new NotFoundException('File not found');
    return { meta: a, data: await this.store.get(a.storageKey) };
  }

  // ---- Email ----------------------------------------------------------------------------------

  /** The operator organization's mail server (Settings > Email), else SampCode's shared server (Integrations). */
  private async sender() {
    const operator = await this.prisma.tenant.findFirst({ where: { platformOperator: true }, select: { id: true } });
    if (operator) return this.email.sender(operator.id);
    return this.email.sender('__no_operator__', null);
  }

  private async sendTicketEmail(t: Ticket, files: Array<{ name: string; contentType: string; data: Buffer }>): Promise<Ticket> {
    let sender;
    try {
      sender = await this.sender();
    } catch (e) {
      const reason = e instanceof EmailError ? e.message : 'The mail server is not set up.';
      return this.prisma.supportTicket.update({
        where: { id: t.id },
        data: { emailState: 'NOT_CONFIGURED', emailError: reason.slice(0, 300) },
      });
    }
    const [member, org] = await Promise.all([
      this.prisma.user.findUnique({ where: { id: t.userId }, select: { name: true, email: true, role: true } }),
      this.prisma.tenant.findUnique({ where: { id: t.tenantId }, select: { name: true } }),
    ]);
    const priority = PRIORITY_LABEL[t.priority as keyof typeof PRIORITY_LABEL] ?? t.priority;
    const attachments: EmailAttachment[] = files.map((f) => ({ filename: f.name, contentType: f.contentType, content: f.data }));
    const lines = [
      `A support ticket was raised in SampCode.`,
      '',
      `Ticket number: ${t.number}`,
      `Priority: ${priority}`,
      `Subject: ${t.subject}`,
      `Raised: ${t.createdAt.toISOString().replace('T', ' ').slice(0, 16)} UTC`,
      '',
      `Contact email: ${t.email}`,
      `Contact phone: ${t.phone ?? 'not given'}`,
      `Member: ${member?.name ?? 'unknown'} <${member?.email ?? 'unknown'}>, ${member?.role ?? ''}`,
      `Organization: ${org?.name ?? 'unknown'}`,
      '',
      'Details:',
      t.details,
      '',
      attachments.length
        ? `Attachments (${attachments.length}): ${files.map((f) => `${f.name} (${Math.ceil(f.data.length / 1024)} KB)`).join(', ')}`
        : 'Attachments: none',
      '',
      `Reply to this email to answer ${t.email} directly. The ticket is also in SampCode > Support Assistance > Support inbox:`,
      `${config().STUDIO_URL.replace(/\/$/, '')}/support?tab=inbox&ticket=${t.id}`,
    ];
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 30_000);
    try {
      await sender.provider.send(
        {
          to: { email: SUPPORT_EMAIL, name: 'SampCode support' },
          subject: `[${t.number}] [${priority}] ${t.subject}`.slice(0, 250),
          text: lines.join('\n'),
          fromName: 'SampCode support',
          replyTo: t.email,
          attachments,
        },
        controller.signal,
      );
      return this.prisma.supportTicket.update({
        where: { id: t.id },
        data: { emailState: 'SENT', emailError: null, emailedAt: new Date() },
      });
    } catch (e) {
      const reason = (e instanceof EmailError ? e.message : 'The email could not be sent.').slice(0, 300);
      // Never the email text or addresses in the log: the ticket number is enough to find it.
      this.log.warn(`Support ticket ${t.number} was saved but its email failed: ${reason}`);
      return this.prisma.supportTicket.update({ where: { id: t.id }, data: { emailState: 'FAILED', emailError: reason } });
    } finally {
      clearTimeout(timer);
    }
  }
}
