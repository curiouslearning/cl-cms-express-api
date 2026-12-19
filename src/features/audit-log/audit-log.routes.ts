import { Router } from 'express';
import { ADMIN_ROLES, requireRole } from '@/shared/auth/auth';
import type { AuditLogService } from './audit-log.service';
import { auditLogQuerySchema } from './audit-log.validation';

/** Mounted at /api/audit-log (session only: a bearer token is refused before the role check). Read only: the log has no route that edits or deletes an entry. */
export function createAuditLogRouter(service: AuditLogService): Router {
  const router = Router();
  // No spec names who reads audit data, so admins only (specs/063-publish-audit-log, Clarifications).
  router.get('/', requireRole(ADMIN_ROLES), async (req, res) => {
    res.json(await service.list(auditLogQuerySchema.parse(req.query)));
  });
  return router;
}
