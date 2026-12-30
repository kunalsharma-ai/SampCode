import type { Router, Response as ExpressResponse } from 'express';
import type { RouteKit } from '../http/routes';
import type { AuthUser } from '../auth/auth.types';
import type { BusinessReportsService } from './business-reports.service';

const READERS = ['ADMIN', 'PROGRAMMER', 'VIEWER'] as const;

/** Reports section (ADR 0073): combined reports across every survey the member can see. */
export class BusinessReportsController {
  constructor(private readonly reports: BusinessReportsService) {}

  options(user: AuthUser) {
    return this.reports.options(user);
  }

  run(user: AuthUser, kind: string, query: unknown) {
    return this.reports.run(user, kind, query);
  }

  async download(user: AuthUser, kind: string, query: unknown, format: 'csv' | 'xlsx', res: ExpressResponse) {
    const file = format === 'csv' ? await this.reports.csv(user, kind, query) : await this.reports.xlsx(user, kind, query);
    res.setHeader(
      'Content-Type',
      format === 'csv' ? 'text/csv; charset=utf-8' : 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
    );
    res.setHeader('Content-Disposition', `attachment; filename="${file.name}"`);
    res.setHeader('Cache-Control', 'no-store');
    res.send(file.data);
  }
}

/** Express routes of BusinessReportsController (mounted by src/http/app.ts). */
export function businessReportsControllerRoutes(r: Router, c: BusinessReportsController, kit: RouteKit) {
  const throttle = { limit: 60, ttl: 60_000 };
  r.get(
    '/api/business-reports/options',
    ...kit.route({ controller: 'BusinessReportsController', handler: 'options', method: 'get', roles: [...READERS], throttle }, (req) =>
      c.options(req.user as AuthUser),
    ),
  );
  for (const format of ['csv', 'xlsx'] as const) {
    r.get(
      `/api/business-reports/:kind/export.${format}`,
      ...kit.route(
        { controller: 'BusinessReportsController', handler: 'download', method: 'get', roles: [...READERS], throttle, raw: true },
        (req, res) => c.download(req.user as AuthUser, req.params.kind as string, req.query, format, res),
      ),
    );
  }
  r.get(
    '/api/business-reports/:kind',
    ...kit.route({ controller: 'BusinessReportsController', handler: 'run', method: 'get', roles: [...READERS], throttle }, (req) =>
      c.run(req.user as AuthUser, req.params.kind as string, req.query),
    ),
  );
}
