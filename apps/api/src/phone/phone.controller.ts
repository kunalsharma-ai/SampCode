import type { Router } from 'express';
import type { RouteKit } from '../http/routes';
import { z } from 'zod';
import { parseBody } from '../common/validation';
import type { AuthUser } from '../auth/auth.types';
import { CAN_EDIT } from '../auth/decorators';
import { isCommonPassword } from '../auth/password-policy';
import { type PhoneService } from './phone.service';

const CALLERS = ['ADMIN', 'PROGRAMMER', 'INTERVIEWER'] as const;
const STAFF = ['ADMIN', 'PROGRAMMER', 'VIEWER'] as const;

const setSchema = z
  .object({
    /** true: add the survey to the phone app (after the confirmation pop-up); false: take it out. */
    enabled: z.boolean().optional(),
    /** Record calls (through the dialer). */
    recordCalls: z.boolean().optional(),
    /** Read to the respondent before they are connected, when calls are recorded. */
    recordingNotice: z.string().max(300).nullable().optional(),
  })
  .refine((v) => v.enabled !== undefined || v.recordCalls !== undefined || v.recordingNotice !== undefined, 'Nothing to change');

const startSchema = z.object({
  name: z.string().trim().min(1, 'Enter the respondent’s name').max(120),
  phone: z.string().trim().min(3, 'Enter the phone number').max(40),
  note: z.string().max(500).optional(),
});

const interviewersSchema = z.object({ interviewerIds: z.array(z.string().min(1).max(64)).max(500) });

const newInterviewerSchema = z.object({
  name: z.string().trim().min(1, 'Enter the interviewer’s name').max(120),
  email: z.string().trim().email().toLowerCase(),
  password: z
    .string()
    .min(10, 'The password needs at least 10 characters')
    .max(200)
    .refine((p) => !isCommonPassword(p), 'This password is too common. Choose another one.'),
  /** false: only create the member (the launch pop-up assigns them when the survey is published). */
  assign: z.boolean().default(true),
});

/** The phone app (ADR 0059): phone-app surveys in Fieldwork > Calls, and calls started in the Android app. */
export class PhoneController {
  constructor(private readonly phone: PhoneService) {}
  state(user: AuthUser, id: string) {
    return this.phone.state(user, id);
  }
  set(user: AuthUser, id: string, body: unknown) {
    return this.phone.set(user, id, parseBody(setSchema, body));
  }
  overview(user: AuthUser) {
    return this.phone.overview(user);
  }
  calls(user: AuthUser, id: string) {
    return this.phone.calls(user, id);
  }
  interviewers(user: AuthUser, id: string) {
    return this.phone.interviewers(user, id);
  }
  setInterviewers(user: AuthUser, id: string, body: unknown) {
    return this.phone.setInterviewers(user, id, parseBody(interviewersSchema, body).interviewerIds);
  }
  addInterviewer(user: AuthUser, id: string, body: unknown) {
    return this.phone.addInterviewer(user, id, parseBody(newInterviewerSchema, body));
  }
  surveys(user: AuthUser) {
    return this.phone.mySurveys(user);
  }
  start(user: AuthUser, id: string, body: unknown) {
    return this.phone.start(user, id, parseBody(startSchema, body));
  }
  mine(user: AuthUser, id: string) {
    return this.phone.mine(user, id);
  }
  again(user: AuthUser, id: string) {
    return this.phone.again(user, id);
  }
}

/** Express routes of PhoneController (mounted by src/http/app.ts). */
export function phoneControllerRoutes(r: Router, c: PhoneController, kit: RouteKit) {
  r.get(
    '/api/surveys/:id/phone',
    ...kit.route({ controller: 'PhoneController', handler: 'state', method: 'get' }, (req) => c.state(req.user as AuthUser, req.params.id)),
  );
  r.put(
    '/api/surveys/:id/phone',
    ...kit.route({ controller: 'PhoneController', handler: 'set', method: 'put', roles: [...CAN_EDIT] }, (req) =>
      c.set(req.user as AuthUser, req.params.id, req.body),
    ),
  );
  r.get(
    '/api/surveys/:id/phone/calls',
    ...kit.route({ controller: 'PhoneController', handler: 'calls', method: 'get', roles: [...STAFF] }, (req) =>
      c.calls(req.user as AuthUser, req.params.id),
    ),
  );
  r.get(
    '/api/surveys/:id/phone/interviewers',
    ...kit.route({ controller: 'PhoneController', handler: 'interviewers', method: 'get', roles: [...STAFF] }, (req) =>
      c.interviewers(req.user as AuthUser, req.params.id),
    ),
  );
  r.put(
    '/api/surveys/:id/phone/interviewers',
    ...kit.route({ controller: 'PhoneController', handler: 'setInterviewers', method: 'put', roles: [...CAN_EDIT] }, (req) =>
      c.setInterviewers(req.user as AuthUser, req.params.id, req.body),
    ),
  );
  r.post(
    '/api/surveys/:id/phone/interviewers',
    ...kit.route({ controller: 'PhoneController', handler: 'addInterviewer', method: 'post', status: 201, roles: ['ADMIN'] }, (req) =>
      c.addInterviewer(req.user as AuthUser, req.params.id, req.body),
    ),
  );
  r.get(
    '/api/phone/overview',
    ...kit.route({ controller: 'PhoneController', handler: 'overview', method: 'get', roles: [...STAFF] }, (req) =>
      c.overview(req.user as AuthUser),
    ),
  );
  r.get(
    '/api/phone/surveys',
    ...kit.route({ controller: 'PhoneController', handler: 'surveys', method: 'get', roles: [...CALLERS] }, (req) =>
      c.surveys(req.user as AuthUser),
    ),
  );
  r.post(
    '/api/phone/surveys/:id/calls',
    ...kit.route({ controller: 'PhoneController', handler: 'start', method: 'post', status: 200, roles: [...CALLERS] }, (req) =>
      c.start(req.user as AuthUser, req.params.id, req.body),
    ),
  );
  r.get(
    '/api/phone/surveys/:id/calls',
    ...kit.route({ controller: 'PhoneController', handler: 'mine', method: 'get', roles: [...CALLERS] }, (req) =>
      c.mine(req.user as AuthUser, req.params.id),
    ),
  );
  r.post(
    '/api/phone/calls/:id/again',
    ...kit.route({ controller: 'PhoneController', handler: 'again', method: 'post', status: 200, roles: [...CALLERS] }, (req) =>
      c.again(req.user as AuthUser, req.params.id),
    ),
  );
}
