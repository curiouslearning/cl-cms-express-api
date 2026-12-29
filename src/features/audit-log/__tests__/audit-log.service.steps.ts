import { autoBindSteps, loadFeature, type StepDefinitions } from 'jest-cucumber';
import type { AccessChange } from '@/shared/http/stored';
import { featurePath } from '@test/support/test-app';
import type { AuditLogRepository } from '../audit-log.repository';
import { createMockAuditLogRepository } from '../audit-log.repository.mock';
import { createAuditLogService, toolChangeRecorder, type AuditEntryInput, type AuditLogService } from '../audit-log.service';
import type { AuditKind } from '../audit-log.types';

const EDITOR = { userId: 'b1000000-0000-4000-8000-000000000002', email: 'editor@curiouslearning.org' };

const publishOf4: AuditEntryInput = {
  kind: 'publish',
  outcome: 'succeeded',
  at: new Date('2026-12-19T10:00:00.000Z'),
  actor: EDITOR,
  revision: 4,
  rollbackOf: null,
  languages: ['en', 'es'],
  manifests: [{ langCode: 'es', manifestId: 'm-es', version: 7 }],
  reason: null,
};

const steps: StepDefinitions = ({ given, when, then, and }) => {
  let base: AuditLogRepository;
  let failures: number;
  let asked: number;
  let nextId: string;
  let errors: { msg: string; fields: Record<string, unknown> | undefined }[];
  let service: AuditLogService;
  let resolved: boolean;
  let waits: number[];
  let hung: boolean;
  let timeouts: number[];

  given(/^an audit log service whose next id is "(.*)"$/, (id: string) => {
    base = createMockAuditLogRepository();
    failures = 0;
    asked = 0;
    nextId = id;
    errors = [];
    resolved = false;
    waits = [];
    hung = false;
    timeouts = [];
    service = createAuditLogService({
      repository: {
        ...base,
        append: (entry) => {
          asked += 1;
          if (hung) return new Promise(() => undefined);
          if (asked <= failures) return Promise.reject(new Error('the database went away'));
          return base.append(entry);
        },
      },
      logger: { error: (msg, fields) => errors.push({ msg, fields }) },
      newId: () => nextId,
      delay: (ms) => {
        waits.push(ms);
        return Promise.resolve();
      },
      // A try's time runs out at once while the store hangs, and never otherwise.
      timeout: (ms) => {
        timeouts.push(ms);
        return hung ? Promise.resolve() : new Promise(() => undefined);
      },
    });
  });

  and('the store never answers', () => {
    hung = true;
  });

  and(/^each try should have been given (\d+) ms$/, (ms: string) => {
    expect(timeouts).toEqual([Number(ms), Number(ms), Number(ms)]);
  });

  and(/^the error log should have "(.*)" for "(.*)" with the error "(.*)"$/, (msg: string, id: string, message: string) => {
    expect(errors).toHaveLength(1);
    expect(errors[0]).toMatchObject({ msg, fields: { entry: { id }, err: { message } } });
  });

  and(/^the store fails (\d+) times?$/, (times: string) => {
    failures = Number(times);
  });

  and(/^the next id is "(.*)"$/, (id: string) => {
    nextId = id;
  });

  when('a succeeded publish of revision 4 by the editor is recorded', async () => {
    await service.record(publishOf4);
    resolved = true;
  });

  and('a failed rollback of revision 1 by the editor is recorded later', async () => {
    await service.record({
      kind: 'rollback',
      outcome: 'failed',
      at: new Date('2026-12-19T10:05:00.000Z'),
      actor: EDITOR,
      revision: null,
      rollbackOf: 1,
      languages: [],
      manifests: [],
      reason: { code: 'ROLLBACK_TARGET_LIVE', message: 'Revision 1 is already live' },
    });
  });

  when(/^the editor's change "(.*)" of "(.*)" through a session is recorded$/, async (operation: string, record: string) => {
    await service.recordChange({
      at: new Date('2026-12-22T09:00:00.000Z'),
      actor: EDITOR,
      via: 'session',
      operation,
      path: `/api/words/${record}`,
      records: [record],
      status: 200,
      tokenId: null,
      access: null,
    });
    resolved = true;
  });

  when(/^the editor's change of a person's access (\{.*\}) is recorded$/, async (json: string) => {
    await service.recordChange({
      at: new Date('2026-12-29T09:00:00.000Z'),
      actor: EDITOR,
      via: 'session',
      operation: 'PATCH /api/users/{email}',
      path: '/api/users/{email}',
      records: ['u-1'],
      status: 200,
      tokenId: null,
      access: JSON.parse(json) as AccessChange,
    });
  });

  then(/^the access listed for "(.*)" should be (\{.*\})$/, async (id: string, json: string) => {
    const { items } = await service.list({ limit: 50, offset: 0 });
    expect(items.map((item) => ({ id: item.id, access: item.change?.access }))).toEqual([{ id, access: JSON.parse(json) as unknown }]);
  });

  then(/^the entry in the error log should have the access (\{.*\})$/, (json: string) => {
    expect(errors).toHaveLength(1);
    expect(errors[0]).toMatchObject({ fields: { entry: { access: JSON.parse(json) as unknown } } });
  });

  and(/^the error log should have "(.*)" with the change "(.*)"$/, (msg: string, id: string) => {
    expect(errors).toEqual([
      {
        msg,
        fields: {
          entry: {
            id,
            kind: 'change',
            outcome: 'succeeded',
            at: '2026-12-22T09:00:00.000Z',
            actorUserId: EDITOR.userId,
            actorEmail: EDITOR.email,
            revision: null,
            rollbackOf: null,
            languages: [],
            manifests: [],
            reason: null,
            via: 'session',
            operation: 'PATCH /api/words/{id}',
            path: '/api/words/w1',
            status: 200,
            records: ['w1'],
            tokenId: null,
            access: null,
          },
          err: { name: 'Error', message: 'the database went away' },
        },
      },
    ]);
  });

  when(/^the editor's MCP tool "(.*)" touching "(.*)" is recorded$/, async (tool: string, ids: string) => {
    await toolChangeRecorder(service, () => new Date('2026-12-22T09:00:00.000Z'))({
      tool,
      user: { id: EDITOR.userId, email: EDITOR.email },
      tokenId: 'token-1',
      ids: ids === '' ? [] : ids.split(', '),
    });
  });

  and(/^the stored change "(.*)" should be via "(.*)", the operation "(.*)", the records "(.*)", the token "(.*)", no path and no status$/, async (id: string, via: string, operation: string, records: string, tokenId: string) => {
    const [row] = (await base.findPage({ limit: 50, offset: 0 })).rows;
    expect(row).toMatchObject({ id, kind: 'change', outcome: 'succeeded', via, operation, records: records.split(', '), tokenId, path: null, status: null, actorUserId: EDITOR.userId });
  });

  then('recording should have resolved', () => {
    expect(resolved).toBe(true);
  });

  then(/^the store should hold (\d+) entr(?:y|ies)$/, async (count: string) => {
    expect((await base.findPage({ limit: 50, offset: 0 })).total).toBe(Number(count));
  });

  and(/^the store should have been asked (\d+) times$/, (times: string) => {
    expect(asked).toBe(Number(times));
  });

  and(/^the stored entry "(.*)" should be that publish$/, async (id: string) => {
    const [row] = (await base.findPage({ limit: 50, offset: 0 })).rows;
    expect(row).toEqual({
      id,
      kind: 'publish',
      outcome: 'succeeded',
      at: publishOf4.at,
      actorUserId: EDITOR.userId,
      actorEmail: EDITOR.email,
      revision: 4,
      rollbackOf: null,
      languages: ['en', 'es'],
      manifests: publishOf4.manifests,
      reason: null,
      via: null,
      operation: null,
      path: null,
      status: null,
      records: [],
      tokenId: null,
      access: null,
    });
  });

  and(/^the waits between tries should be "(.*)"$/, (expected: string) => {
    expect(waits.length === 0 ? 'none' : waits.join(', ')).toBe(expected);
  });

  and('no error should have been logged', () => {
    expect(errors).toEqual([]);
  });

  and(/^the error log should have "(.*)" with the entry "(.*)" and the store's error$/, (msg: string, id: string) => {
    expect(errors).toEqual([
      {
        msg,
        fields: {
          entry: {
            id,
            kind: 'publish',
            outcome: 'succeeded',
            at: '2026-12-19T10:00:00.000Z',
            actorUserId: EDITOR.userId,
            actorEmail: EDITOR.email,
            revision: 4,
            rollbackOf: null,
            languages: ['en', 'es'],
            manifests: publishOf4.manifests,
            reason: null,
            via: null,
            operation: null,
            path: null,
            status: null,
            records: [],
            tokenId: null,
            access: null,
          },
          err: { name: 'Error', message: 'the database went away' },
        },
      },
    ]);
  });

  then(/^the list of (\d+) from (\d+) should be:$/, async (limit: string, offset: string, json: string) => {
    expect(await service.list({ limit: Number(limit), offset: Number(offset) })).toEqual(JSON.parse(json));
  });

  and(/^the "(.*)" list of (\d+) from (\d+) should hold "(.*)" of (\d+)$/, async (kind: string, limit: string, offset: string, ids: string, total: string) => {
    const list = await service.list({ kind: kind as AuditKind, limit: Number(limit), offset: Number(offset) });
    expect(list.items.map((item) => item.id).join(', ')).toBe(ids);
    expect(list.total).toBe(Number(total));
  });
};

autoBindSteps([loadFeature(featurePath(__dirname, 'audit-log.service.feature'))], [steps]);
