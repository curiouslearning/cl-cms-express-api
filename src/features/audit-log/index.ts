// Audit log (Git Issue #63): an append-only record of each Publish, rollback, promote and demote.
export { auditEntriesTable } from './audit-log.schema';
export { AUDIT_KINDS, AUDIT_OUTCOMES } from './audit-log.types';
export type { AuditKind, AuditManifestRef, AuditOutcome, AuditReason } from './audit-log.types';
export type { AuditEntryRecord, AuditLogRepository } from './audit-log.repository';
export { createMockAuditLogRepository } from './audit-log.repository.mock';
export { createPostgresAuditLogRepository } from './audit-log.repository.postgres';
