import type { StepDefinitions } from 'jest-cucumber';
import type { AccessChange } from '@/shared/http/stored';
import type { AuditEntryRecord, AuditLogRepository } from '../audit-log.repository';
import type { AuditRecordType } from '../audit-log.record-types';
import type { AuditKind, AuditOutcome, AuditVia } from '../audit-log.types';

export type AuditLogRepositoryFactory = () => Promise<AuditLogRepository>;

/** The contract every AuditLogRepository implementation must pass (audit-log.repository.feature). */
export const auditLogRepositoryContract =
  (factory: AuditLogRepositoryFactory): StepDefinitions =>
  ({ given, when, then, and }) => {
    let repo: AuditLogRepository;
    let appended: Map<string, AuditEntryRecord>;

    given('an empty audit log repository', async () => {
      repo = await factory();
      appended = new Map();
    });

    const entry = (id: string, kind: AuditKind, outcome: AuditOutcome, at: string): AuditEntryRecord => ({
      id,
      kind,
      outcome,
      at: new Date(at),
      actorUserId: 'b1000000-0000-4000-8000-000000000002',
      actorEmail: 'editor@curiouslearning.org',
      revision: kind === 'rollback' ? 3 : 1,
      rollbackOf: kind === 'rollback' ? 1 : null,
      languages: ['en', 'es'],
      manifests: [{ langCode: 'es', manifestId: 'm-es', version: 4 }],
      reason: outcome === 'failed' ? { code: 'MISSING_FILES', message: '1 file(s) are missing' } : null,
      via: null,
      operation: null,
      path: null,
      status: null,
      records: [],
      tokenId: null,
      access: null,
    });

    when(/^the entry "(.*)" is appended: a "(.*)" that "(.*)" at "(.*)"$/, async (id: string, kind: string, outcome: string, at: string) => {
      const row = entry(id, kind as AuditKind, outcome as AuditOutcome, at);
      if (!appended.has(id)) appended.set(id, row);
      await repo.append(row);
    });

    // Git Issue #171: an entry of another person than the default editor.
    when(/^the person "(.*)" adds the entry "(.*)": a "(.*)" that "(.*)" at "(.*)"$/, async (actorUserId: string, id: string, kind: string, outcome: string, at: string) => {
      await repo.append({ ...entry(id, kind as AuditKind, outcome as AuditOutcome, at), actorUserId });
    });

    when(/^the change "(.*)" is appended: "(.*)" via "(.*)" touching "(.*)" at "(.*)"$/, async (id: string, operation: string, via: string, records: string, at: string) => {
      const rest = via !== 'mcp';
      const row: AuditEntryRecord = {
        ...entry(id, 'change', 'succeeded', at),
        revision: null,
        rollbackOf: null,
        languages: [],
        manifests: [],
        via: via as AuditVia,
        operation,
        path: rest ? `/api/words/${records.split(', ')[0] ?? ''}` : null,
        status: rest ? 200 : null,
        records: records.split(', '),
        tokenId: via === 'session' ? null : `token-of-${id}`,
      };
      if (!appended.has(id)) appended.set(id, row);
      await repo.append(row);
    });

    // Git Issue #178: a change of a person's role or review languages.
    when(/^the change "(.*)" is appended with the access (\{.*\})$/, async (id: string, json: string) => {
      const row: AuditEntryRecord = {
        ...entry(id, 'change', 'succeeded', '2026-12-29T10:00:00.000Z'),
        via: 'session',
        operation: 'PATCH /api/users/{email}',
        path: '/api/users/{email}',
        status: 200,
        records: ['u-1'],
        access: JSON.parse(json) as AccessChange,
      };
      appended.set(id, row);
      await repo.append(row);
    });

    const page = async (expected: string, total: string, query: Parameters<AuditLogRepository['findPage']>[0]): Promise<void> => {
      const found = await repo.findPage(query);
      expect(found.rows.map((row) => row.id).join(', ')).toBe(expected);
      expect(found.total).toBe(Number(total));
    };

    then(/^the page of (\d+) from (\d+) should be "(.*)" of (\d+)$/, (limit: string, offset: string, expected: string, total: string) =>
      page(expected, total, { limit: Number(limit), offset: Number(offset) }),
    );

    then(/^the "(.*)" page of (\d+) from (\d+) should be "(.*)" of (\d+)$/, (kind: string, limit: string, offset: string, expected: string, total: string) =>
      page(expected, total, { kind: kind as AuditKind, limit: Number(limit), offset: Number(offset) }),
    );

    and(/^the page from "(.*)" to "(.*)" should be "(.*)" of (\d+)$/, (from: string, to: string, expected: string, total: string) =>
      page(expected, total, { from: new Date(from), to: new Date(to), limit: 50, offset: 0 }),
    );

    and(/^the "(.*)" page from "(.*)" to "(.*)" should be "(.*)" of (\d+)$/, (kind: string, from: string, to: string, expected: string, total: string) =>
      page(expected, total, { kind: kind as AuditKind, from: new Date(from), to: new Date(to), limit: 50, offset: 0 }),
    );

    then(/^the page for the record "(.*)" should be "(.*)" of (\d+)$/, (record: string, expected: string, total: string) =>
      page(expected, total, { record, limit: 50, offset: 0 }),
    );

    then(/^the page for the person "(.*)" should be "(.*)" of (\d+)$/, (actor: string, expected: string, total: string) =>
      page(expected, total, { actor, limit: 50, offset: 0 }),
    );

    and(/^the "(.*)" page for the person "(.*)" should be "(.*)" of (\d+)$/, (kind: string, actor: string, expected: string, total: string) =>
      page(expected, total, { kind: kind as AuditKind, actor, limit: 50, offset: 0 }),
    );

    then(/^the page for the kind of record "(.*)" should be "(.*)" of (\d+)$/, (recordType: string, expected: string, total: string) =>
      page(expected, total, { recordType: recordType as AuditRecordType, limit: 50, offset: 0 }),
    );

    then(
      /^the page of (\d+) from (\d+) for the kind of record "(.*)" and the person "(.*)" should be "(.*)" of (\d+)$/,
      (limit: string, offset: string, recordType: string, actor: string, expected: string, total: string) =>
        page(expected, total, { recordType: recordType as AuditRecordType, actor, limit: Number(limit), offset: Number(offset) }),
    );

    and(/^the entry "(.*)" should read back whole$/, async (id: string) => {
      const found = (await repo.findPage({ limit: 50, offset: 0 })).rows.find((row) => row.id === id);
      expect(found).toEqual(appended.get(id));
    });

    and(/^the entry "(.*)" should be a "(.*)" that "(.*)"$/, async (id: string, kind: string, outcome: string) => {
      const found = (await repo.findPage({ limit: 50, offset: 0 })).rows.find((row) => row.id === id);
      expect(found).toMatchObject({ kind, outcome });
    });
  };
