import type { AuditEntryRecord } from './audit-log.repository';

/** A fresh environment has no audit entry. */
export const auditLogFixtures = (): AuditEntryRecord[] => [];
