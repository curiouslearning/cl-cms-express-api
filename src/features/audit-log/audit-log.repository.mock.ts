import { auditLogFixtures } from './audit-log.fixtures';
import { matches, type AuditEntryRecord, type AuditLogRepository } from './audit-log.repository';

/** In-memory audit log over a private copy of the seed; `seq` keeps insertion order for ties. */
export function createMockAuditLogRepository(seed: AuditEntryRecord[] = auditLogFixtures()): AuditLogRepository {
  const rows: { entry: AuditEntryRecord; seq: number }[] = seed.map((entry, i) => ({ entry: structuredClone(entry), seq: i + 1 }));
  return {
    append: (entry) => {
      if (!rows.some((row) => row.entry.id === entry.id)) rows.push({ entry: structuredClone(entry), seq: rows.length + 1 });
      return Promise.resolve();
    },
    findPage: ({ limit, offset, ...filter }) => {
      const found = rows
        .filter((row) => matches(row.entry, filter))
        .sort((a, b) => b.entry.at.getTime() - a.entry.at.getTime() || b.seq - a.seq);
      return Promise.resolve({ rows: found.slice(offset, offset + limit).map((row) => structuredClone(row.entry)), total: found.length });
    },
  };
}
