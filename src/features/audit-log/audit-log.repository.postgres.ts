import { and, arrayContains, count, desc, eq, gte, lt, type SQL } from 'drizzle-orm';
import type { Database } from '@/shared/db/client';
import type { AuditEntryFilter, AuditLogRepository } from './audit-log.repository';
import { auditEntriesTable as entries } from './audit-log.schema';

/** Every column but `seq`. */
const columns = {
  id: entries.id,
  kind: entries.kind,
  outcome: entries.outcome,
  at: entries.at,
  actorUserId: entries.actorUserId,
  actorEmail: entries.actorEmail,
  revision: entries.revision,
  rollbackOf: entries.rollbackOf,
  languages: entries.languages,
  manifests: entries.manifests,
  reason: entries.reason,
  via: entries.via,
  operation: entries.operation,
  path: entries.path,
  status: entries.status,
  records: entries.records,
  tokenId: entries.tokenId,
};

const where = ({ kind, from, to, record, actor }: AuditEntryFilter): SQL | undefined =>
  and(
    kind === undefined ? undefined : eq(entries.kind, kind),
    from === undefined ? undefined : gte(entries.at, from),
    to === undefined ? undefined : lt(entries.at, to),
    // `records @> array[record]`, which the GIN index serves.
    record === undefined ? undefined : arrayContains(entries.records, [record]),
    actor === undefined ? undefined : eq(entries.actorUserId, actor),
  );

/** Postgres implementation of AuditLogRepository; behaves like the mock. */
export function createPostgresAuditLogRepository(db: Database): AuditLogRepository {
  return {
    append: async (entry) => {
      await db.insert(entries).values(entry).onConflictDoNothing({ target: entries.id });
    },
    findPage: async ({ limit, offset, ...filter }) => {
      const [rows, totals] = await Promise.all([
        db.select(columns).from(entries).where(where(filter)).orderBy(desc(entries.at), desc(entries.seq)).limit(limit).offset(offset),
        db.select({ total: count() }).from(entries).where(where(filter)),
      ]);
      return { rows, total: totals[0]?.total ?? 0 };
    },
  };
}
