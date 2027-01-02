'use client';

export class ApiError extends Error {
  constructor(
    public status: number,
    public body: { message?: string | string[]; issues?: Array<{ path: string; message: string }>; [k: string]: unknown },
  ) {
    super(Array.isArray(body?.message) ? body.message.join(', ') : (body?.message ?? `Request failed (${status})`));
  }
}

/** A finished request: status and body text, shared by everyone who asked for the same GET at the same time. */
interface Raw {
  status: number;
  ok: boolean;
  text: string;
}

/**
 * GET requests in flight, by path (2026-12-31 performance work). Several parts of a page often ask for the same
 * thing as it opens (a survey's links, countries, phone state); they now share one request. Only requests in
 * flight are shared, nothing is kept after the answer arrives, and any change (POST, PUT, DELETE…) starts
 * later reads afresh, so no one is handed data from before their own change.
 */
const inFlight = new Map<string, Promise<Raw>>();

async function send(path: string, method: string, body: unknown): Promise<Raw> {
  const res = await fetch(`/api${path}`, {
    method,
    credentials: 'same-origin',
    headers: {
      ...(body !== undefined ? { 'Content-Type': 'application/json' } : {}),
      ...(method !== 'GET' ? { 'x-zapx-csrf': '1' } : {}),
    },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  return { status: res.status, ok: res.ok, text: res.status === 204 ? '' : await res.text().catch(() => '') };
}

/** SampCode is closed or under maintenance (ADR 0109): components/ServiceNotice.tsx shows it over the page. */
export const CLOSED_EVENT = 'sampcode:closed';
function announceClosed(data: unknown) {
  const { code, message } = data as { code?: string; message?: string };
  if (code !== 'APPLICATION_OFF' && code !== 'MAINTENANCE') return;
  if (typeof window !== 'undefined') window.dispatchEvent(new CustomEvent(CLOSED_EVENT, { detail: message }));
}

/** Fetch wrapper: same-origin cookie session + CSRF header on every change. */
export async function api<T = unknown>(path: string, init: { method?: string; body?: unknown } = {}): Promise<T> {
  const method = init.method ?? (init.body === undefined ? 'GET' : 'POST');
  let raw: Raw;
  if (method === 'GET') {
    let pending = inFlight.get(path);
    if (!pending) {
      pending = send(path, method, init.body).finally(() => {
        if (inFlight.get(path) === pending) inFlight.delete(path);
      });
      inFlight.set(path, pending);
    }
    raw = await pending;
  } else {
    inFlight.clear();
    raw = await send(path, method, init.body);
  }
  // The Console has its own sign-in (ADR 0106).
  const signIn = path.startsWith('/console/') ? '/console/login' : '/login';
  if (raw.status === 401 && typeof window !== 'undefined' && !window.location.pathname.startsWith(signIn)) {
    window.location.href = `${signIn}?next=${encodeURIComponent(window.location.pathname)}`;
  }
  if (raw.status === 204) return undefined as T;
  // Each caller gets its own copy of the answer, so one changing it never affects another.
  let data: unknown;
  try {
    data = JSON.parse(raw.text);
  } catch {
    data = {};
  }
  // The super admin suspended the organization: show why instead of a broken page.
  if (raw.status === 403 && (data as { code?: string }).code === 'ORG_SUSPENDED' && typeof window !== 'undefined') {
    if (!window.location.pathname.startsWith('/suspended')) window.location.href = '/suspended';
  }
  if (raw.status === 503) announceClosed(data);
  if (!raw.ok) throw new ApiError(raw.status, data as ApiError['body']);
  return data as T;
}

/** Ends the session, and for someone who came with a Sampledge account also the one there (ADR 0107). */
export async function signOut(everywhere = false) {
  const r = await api<{ url?: string } | undefined>(everywhere ? '/auth/logout-all' : '/auth/logout', { method: 'POST' });
  window.location.href = r?.url ?? '/login';
}

/** The member's features right now (super admin control), from GET /api/me/entitlements. */
export interface Entitlements {
  version: string;
  plan: string | null;
  surface: 'web' | 'mobile';
  suspended: boolean;
  surfaceAllowed: boolean;
  features: Record<string, boolean>;
}

/** Whether a feature is on. Before entitlements are known (older API), everything shows. */
export const hasFeature = (me: Pick<Me, 'entitlements'> | null | undefined, key: string) =>
  !me?.entitlements || me.entitlements.features[key] === true;

export interface Me {
  id: string;
  email: string;
  name: string;
  role: 'ADMIN' | 'PROGRAMMER' | 'VIEWER' | 'INTERVIEWER';
  projectScope: 'ALL' | 'ASSIGNED';
  tenant: { id: string; name: string };
  /** Administrator of the organization that runs this installation: may open Settings > Integrations. */
  canManageIntegrations?: boolean;
  /** Super admin of the whole installation: may open the super admin console. */
  superAdmin?: boolean;
  /** Issue #145: what this member may do (permission checkboxes); missing on older servers = the role's default. */
  permissions?: string[];
  /** ADR 0072: what this member may do per option (Access, Edit, Delete); read with `canDo` in lib/permissions. */
  access?: import('./permissions').Access;
  /** Features of this member in the web CRM; kept up to date live by useMe. */
  entitlements?: Entitlements;
}

/** Multipart upload (files) with the same session and CSRF handling as `api`. */
export async function upload<T = unknown>(path: string, form: FormData): Promise<T> {
  const res = await fetch(`/api${path}`, { method: 'POST', credentials: 'same-origin', headers: { 'x-zapx-csrf': '1' }, body: form });
  if (res.status === 401 && typeof window !== 'undefined')
    window.location.href = `/login?next=${encodeURIComponent(window.location.pathname)}`;
  const data = await res.json().catch(() => ({}));
  if (res.status === 503) announceClosed(data);
  if (!res.ok) throw new ApiError(res.status, data);
  return data as T;
}

/** A background job (Milestone 7), as GET /api/jobs/:id returns it. */
export interface Job<R = Record<string, unknown>> {
  id: string;
  type: 'export' | 'qa_run' | 'ai_propose';
  surveyId: string | null;
  status: 'QUEUED' | 'RUNNING' | 'SUCCEEDED' | 'FAILED' | 'CANCELLED';
  progress: number;
  progressNote: string | null;
  result: R | null;
  error: string | null;
  attempts: number;
  cancelRequested: boolean;
  createdAt: string;
  startedAt: string | null;
  finishedAt: string | null;
}

export const jobDone = (j: Job<unknown>) => j.status === 'SUCCEEDED' || j.status === 'FAILED' || j.status === 'CANCELLED';

/**
 * Poll a job until it finishes, reporting each update. Resolves with the finished job; rejects with
 * an Error carrying the job's message when it failed or was cancelled.
 */
export async function waitForJob<R>(id: string, onUpdate?: (j: Job<R>) => void, signal?: { stopped: boolean }): Promise<Job<R>> {
  let delay = 500;
  for (;;) {
    const j = await api<Job<R>>(`/jobs/${id}`);
    onUpdate?.(j);
    if (j.status === 'SUCCEEDED') return j;
    if (j.status === 'FAILED') throw new Error(j.error ?? 'The job failed.');
    if (j.status === 'CANCELLED') throw new Error('The job was cancelled.');
    if (signal?.stopped) return j;
    await new Promise((r) => setTimeout(r, delay));
    delay = Math.min(3000, Math.round(delay * 1.5));
  }
}
