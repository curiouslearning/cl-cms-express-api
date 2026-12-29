import { and, arrayContains, count, desc, eq, gte, inArray, lt, or, sql, type SQL } from 'drizzle-orm';
import type { Database } from '@/shared/db/client';
import { ruleOf, type AuditRecordType } from './audit-log.record-types';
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
  access: entries.access,
};

/** `recordTypeOf` in SQL (#171): the entry's kind, the mount in a REST operation, or the start of an MCP tool's name. */
const isOfType = (recordType: AuditRecordType): SQL | undefined => {
  const { kinds, mounts, tools } = ruleOf(recordType);
  return or(
    kinds.length === 0 ? undefined : inArray(entries.kind, [...kinds]),
    inArray(sql`split_part(${entries.operation}, '/', 3)`, [...mounts]),
    ...tools.map((prefix) => sql`starts_with(${entries.operation}, ${prefix})`),
  );
};

const where = ({ kind, from, to, record, actor, recordType }: AuditEntryFilter): SQL | undefined =>
  and(
    kind === undefined ? undefined : eq(entries.kind, kind),
    from === undefined ? undefined : gte(entries.at, from),
    to === undefined ? undefined : lt(entries.at, to),
    // `records @> array[record]`, which the GIN index serves.
    record === undefined ? undefined : arrayContains(entries.records, [record]),
    actor === undefined ? undefined : eq(entries.actorUserId, actor),
    recordType === undefined ? undefined : isOfType(recordType),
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
