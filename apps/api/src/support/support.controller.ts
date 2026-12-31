import type { Request, Response, Router } from 'express';
import type { RouteKit } from '../http/routes';
import type { AuthUser, RoleName } from '../auth/auth.types';
import { sendBytes } from '../common/send-bytes';
import { type SupportService } from './support.service';
import { MAX_FILE_MB, MAX_FILES } from './support-files';

/**
 * Support Assistance (ADR 0079). Every team member (administrators, programmers, interviewers) can chat with
 * support and raise tickets, so nobody is ever locked out of help: these routes are outside the feature gate
 * and the permissions grid. Viewers are outside people who only see the survey status dashboard (ADR 0080),
 * so they have no Support Assistance.
 * The /api/support/inbox routes are for the SampCode support team only (checked in SupportService).
 */
export class SupportController {
  constructor(readonly support: SupportService) {}

  async download(user: AuthUser, ticketId: string, fileId: string, req: Request, res: Response) {
    const { meta, data } = await this.support.attachment(user, ticketId, fileId);
    res.setHeader('Content-Type', meta.contentType);
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('Cache-Control', 'private, no-store');
    res.setHeader('Content-Security-Policy', "default-src 'none'; sandbox");
    res.setHeader('Content-Disposition', `attachment; filename*=UTF-8''${encodeURIComponent(meta.name)}`);
    sendBytes(req, res, data);
  }
}

const SUPPORT_ROLES: RoleName[] = ['ADMIN', 'PROGRAMMER', 'INTERVIEWER'];

// Chat messages: a person types, so 30 a minute is plenty. Tickets: 20 every 10 minutes per address
// (offices share one address); each member can also raise at most 10 an hour (SupportService).
const CHAT_THROTTLE = { limit: 30, ttl: 60_000 };
const TICKET_THROTTLE = { limit: 20, ttl: 10 * 60_000 };

/** Express routes of SupportController (mounted by src/http/app.ts). */
export function supportControllerRoutes(r: Router, c: SupportController, kit: RouteKit) {
  const s = c.support;
  const route = (handler: string, method: 'get' | 'post' | 'patch', extra: Record<string, unknown> = {}) => ({
    controller: 'SupportController',
    handler,
    method,
    roles: [...SUPPORT_ROLES],
    ...extra,
  });
  const me = (req: { user?: unknown }) => req.user as AuthUser;

  r.get('/api/support/summary', ...kit.route(route('summary', 'get'), (req) => s.summary(me(req))));
  r.get('/api/support/email-status', ...kit.route(route('emailStatus', 'get'), (req) => s.emailStatus(me(req))));

  r.get('/api/support/chat', ...kit.route(route('myChat', 'get'), (req) => s.myChat(me(req))));
  r.post(
    '/api/support/chat/messages',
    ...kit.route(route('sendMine', 'post', { throttle: CHAT_THROTTLE }), (req) => s.sendMine(me(req), req.body)),
  );

  r.get('/api/support/tickets', ...kit.route(route('myTickets', 'get'), (req) => s.myTickets(me(req))));
  r.post(
    '/api/support/tickets',
    ...kit.route(
      route('createTicket', 'post', {
        throttle: TICKET_THROTTLE,
        // A little over the per-file limit so the service can answer with a clear message naming the file.
        uploads: {
          field: 'attachments',
          maxCount: MAX_FILES,
          limits: { fileSize: (MAX_FILE_MB + 1) * 1024 * 1024, files: MAX_FILES, fields: 10 },
        },
      }),
      (req) => s.createTicket(me(req), req.body, req.files ?? []),
    ),
  );
  r.get(
    '/api/support/tickets/:id/files/:fileId',
    ...kit.route(route('download', 'get', { raw: true }), (req, res) => c.download(me(req), req.params.id, req.params.fileId, req, res)),
  );

  r.get('/api/support/inbox/chats', ...kit.route(route('inboxChats', 'get'), (req) => s.inboxChats(me(req))));
  r.get('/api/support/inbox/chats/:id', ...kit.route(route('inboxChat', 'get'), (req) => s.inboxChat(me(req), req.params.id)));
  r.post(
    '/api/support/inbox/chats/:id/messages',
    ...kit.route(route('reply', 'post', { throttle: CHAT_THROTTLE }), (req) => s.reply(me(req), req.params.id, req.body)),
  );
  r.patch(
    '/api/support/inbox/chats/:id',
    ...kit.route(route('setChatStatus', 'patch'), (req) => s.setChatStatus(me(req), req.params.id, req.body)),
  );
  r.get('/api/support/inbox/tickets', ...kit.route(route('inboxTickets', 'get'), (req) => s.inboxTickets(me(req))));
  r.patch(
    '/api/support/inbox/tickets/:id',
    ...kit.route(route('setTicketStatus', 'patch'), (req) => s.setTicketStatus(me(req), req.params.id, req.body)),
  );
  r.post(
    '/api/support/inbox/tickets/:id/resend',
    ...kit.route(route('resendTicket', 'post', { status: 200, throttle: TICKET_THROTTLE }), (req) =>
      s.resendTicket(me(req), req.params.id),
    ),
  );
}
