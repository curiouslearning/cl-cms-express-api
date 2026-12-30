// Audit log (Git Issue #63): an append-only record of each Publish, rollback, promote and demote, and of every other change (#118).
import type { Router } from 'express';
import { createAuditLogRouter } from './audit-log.routes';
import { createAuditLogService, type AuditChangeRecorder, type AuditLogServiceDeps, type AuditRecorder } from './audit-log.service';

/**
 * Composition root: the read router (`GET /api/audit-log`), the `record` port other features are given, and the
 * `recordChange` port of the REST mounts and the MCP registry (#118).
 */
export function auditLogModule(deps: AuditLogServiceDeps): { router: Router; recorder: AuditRecorder; changes: AuditChangeRecorder } {
  const service = createAuditLogService(deps);
  return { router: createAuditLogRouter(service), recorder: { record: service.record }, changes: { recordChange: service.recordChange } };
}

export { auditEntriesTable } from './audit-log.schema';
export { AUDIT_KINDS, AUDIT_OUTCOMES, AUDIT_VIA } from './audit-log.types';
export type { AuditChange, AuditKind, AuditManifestRef, AuditOutcome, AuditReason, AuditVia } from './audit-log.types';
export type { AuditEntryRecord, AuditLogRepository } from './audit-log.repository';
export { createMockAuditLogRepository } from './audit-log.repository.mock';
export { createPostgresAuditLogRepository } from './audit-log.repository.postgres';
export type { AuditActor, AuditEntry, AuditEntryList, AuditPerson } from './audit-log.types';
export { createAuditLogService, NOT_RECORDED_MESSAGE, RECORD_ATTEMPTS, toolChangeRecorder } from './audit-log.service';
export type { AuditChangeInput, AuditChangeRecorder, AuditToolWrite, AuditEntryInput, AuditLogService, AuditRecorder } from './audit-log.service';
export { recordChanges } from './audit-log.changes';
export { NOT_RECORDED, NOT_RECORDED_TOOLS, RECORDED_WHEN_STORED, RECORDED_WHEN_STORED_TOOLS } from './audit-log.coverage';
