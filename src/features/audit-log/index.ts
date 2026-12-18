// Audit log (Git Issue #63): an append-only record of each Publish, rollback, promote and demote.
import type { Router } from 'express';
import { createAuditLogRouter } from './audit-log.routes';
import { createAuditLogService, type AuditLogServiceDeps, type AuditRecorder } from './audit-log.service';

/** Composition root: the read router (`GET /api/audit-log`) and the `record` port other features are given. */
export function auditLogModule(deps: AuditLogServiceDeps): { router: Router; recorder: AuditRecorder } {
  const service = createAuditLogService(deps);
  return { router: createAuditLogRouter(service), recorder: { record: service.record } };
}

export { auditEntriesTable } from './audit-log.schema';
export { AUDIT_KINDS, AUDIT_OUTCOMES } from './audit-log.types';
export type { AuditKind, AuditManifestRef, AuditOutcome, AuditReason } from './audit-log.types';
export type { AuditEntryRecord, AuditLogRepository } from './audit-log.repository';
export { createMockAuditLogRepository } from './audit-log.repository.mock';
export { createPostgresAuditLogRepository } from './audit-log.repository.postgres';
export type { AuditActor, AuditEntry, AuditEntryList } from './audit-log.types';
export { createAuditLogService, NOT_RECORDED_MESSAGE, RECORD_ATTEMPTS } from './audit-log.service';
export type { AuditEntryInput, AuditLogService, AuditRecorder } from './audit-log.service';
