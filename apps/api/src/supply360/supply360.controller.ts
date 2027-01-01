import type { Router } from 'express';
import type { RouteKit, RouteOptions } from '../http/routes';
import type { AuthUser } from '../auth/auth.types';
import type { Supply360Service } from './supply360.service';

/** Settings > Supply360 (ADR 0096). Administrators only, signed in (never through an API key). */
export function supply360ControllerRoutes(r: Router, c: Supply360Service, kit: RouteKit) {
  const opts = (handler: string, method: 'get' | 'put' | 'post'): RouteOptions => ({
    controller: 'Supply360Controller',
    handler,
    method,
    roles: ['ADMIN'],
  });
  r.get('/api/supply360', ...kit.route(opts('view', 'get'), (req) => c.view(req.user as AuthUser)));
  r.put('/api/supply360', ...kit.route(opts('save', 'put'), (req) => c.save(req.user as AuthUser, req.body)));
  r.post('/api/supply360/api-key', ...kit.route(opts('newKey', 'post'), (req) => c.newKey(req.user as AuthUser)));
  r.post('/api/supply360/rotate-secret', ...kit.route(opts('rotateSecret', 'post'), (req) => c.rotateSecret(req.user as AuthUser)));
  r.post('/api/supply360/surveys/:id/send', ...kit.route(opts('resend', 'post'), (req) => c.resend(req.user as AuthUser, req.params.id)));
  r.post(
    '/api/supply360/send-all-live',
    ...kit.route({ ...opts('sendAllLive', 'post'), throttle: { limit: 3, ttl: 60_000 } }, (req) => c.sendAllLive(req.user as AuthUser)),
  );
}
