import type { auditEntriesTable } from './audit-log.schema';
import type { AuditKind } from './audit-log.types';

/** A stored audit entry (the table row without its insertion order). */
export type AuditEntryRecord = Omit<typeof auditEntriesTable.$inferSelect, 'seq'>;

/** Which entries a read wants: one kind, and `from` (inclusive) to `to` (exclusive); each optional. */
export interface AuditEntryFilter {
  kind?: AuditKind | undefined;
  from?: Date | undefined;
  to?: Date | undefined;
}

/** One page of entries, newest first, and how many entries match the filter. */
export interface AuditEntryPage {
  rows: AuditEntryRecord[];
  total: number;
}

/** Append-only: there is no update and no delete. */
export interface AuditLogRepository {
  /** Stores an entry; an id already stored keeps the first entry (so a retried append is not doubled). */
  append: (entry: AuditEntryRecord) => Promise<void>;
  /** The entries matching the filter, newest first (ties: the later-stored first), after skipping `offset`. */
  findPage: (query: AuditEntryFilter & { limit: number; offset: number }) => Promise<AuditEntryPage>;
}

/** True when the entry matches the filter (the mock's filter; the Postgres query says the same). */
export const matches = (entry: AuditEntryRecord, { kind, from, to }: AuditEntryFilter): boolean =>
  (kind === undefined || entry.kind === kind) && (from === undefined || entry.at >= from) && (to === undefined || entry.at < to);
