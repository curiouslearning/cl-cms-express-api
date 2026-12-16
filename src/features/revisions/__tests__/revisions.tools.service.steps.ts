import { autoBindSteps, loadFeature, type StepDefinitions } from 'jest-cucumber';
import { featurePath } from '@test/support/test-app';
import { createMcpRegistry, type ToolContext, type ToolResult } from '@/features/mcp';
import type { Role } from '@/shared/auth/auth';
import { AppError } from '@/shared/http/errors';
import { createLogger } from '@/shared/http/logging';
import { revisionsTools, type PersonRef } from '../mcp/revisions.tools';
import type { RevisionsService } from '../revisions.service';
import type { LiveRevision, RevisionDetail, RevisionPreview } from '../revisions.types';

const caller: ToolContext = {
  user: { id: 'c2000000-0000-4000-8000-000000000003', email: 'contributor@example.org', role: 'contributor', credential: 'bearer' },
  role: 'contributor',
  ownerRole: 'contributor',
  tokenId: 'token-1',
  permission: 'upload',
  publicBase: 'https://api.example.org',
  ownerKey: 'contributor@example.org',
  touched: () => undefined,
};

const pick = (value: unknown, dotted: string): unknown =>
  dotted.split('.').reduce<unknown>((v, key) => (v as Record<string, unknown> | undefined)?.[key], value);

const languageFile = (langCode: string, appIds: string[]): { path: string; json: unknown } => ({
  path: `static/v2/languages/${langCode}.json`,
  json: { langCode, apps: appIds.map((id) => ({ id })) },
});

/** The preview of the Background: "en" changed, "old" dropped (deleted); a problem in "en" and one in "fr". */
const previewFixture = (): RevisionPreview => ({
  comparedTo: { number: 4, rollbackOf: null },
  summary: { languageCount: 1, appCount: 1 },
  anythingToPublish: true,
  changes: [
    { langCode: 'en', change: 'changed', reason: null, fields: ['name'], apps: [], order: null },
    { langCode: 'old', change: 'dropped', reason: 'deleted', fields: [], apps: [], order: null },
  ],
  problems: [
    { langCode: 'en', appId: 'crwp:the-cat::en', problem: { code: 'missing-runtime', missing: 'engine-pack' } },
    { langCode: 'fr', appId: 'ftm::fr', problem: { code: 'missing-runtime', missing: 'engine-record' } },
  ],
});

const steps: StepDefinitions = ({ given, when, then }) => {
  let live: LiveRevision;
  let files: { path: string; json: unknown }[];
  let preview: () => Promise<RevisionPreview>;
  let people: Map<string, PersonRef>;
  let languages: Set<string>;
  let result: ToolResult | undefined;

  beforeEach(() => {
    live = { live: null, running: null };
    files = [];
    preview = () => Promise.resolve(previewFixture());
    people = new Map();
    languages = new Set();
    result = undefined;
  });

  const answer = (): unknown => {
    if (result === undefined || result.isError === true) throw new Error(`expected an answer, got ${JSON.stringify(result)}`);
    return result.structuredContent;
  };

  given(
    /^the live revision (\d+) was published by "(.*)" and lists "(.*)" with "(.*)" and "(.*)" with "(.*)"$/,
    (number: string, by: string, first: string, firstApp: string, second: string, secondApp: string) => {
      live = {
        ...live,
        live: {
          number: Number(number),
          state: 'published',
          startedBy: by,
          startedAt: '2026-12-10T08:59:58.000Z',
          finishedAt: '2026-12-10T09:00:00.000Z',
          summary: { languageCount: 2, appCount: 2 },
          warnings: [],
          rollbackOf: null,
        },
      };
      files = [languageFile(first, [firstApp]), languageFile(second, [secondApp]), { path: 'static/v2/index.json', json: {} }];
    },
  );

  given(/^the live revision has (\d+) warnings$/, (count: string) => {
    if (live.live === null) throw new Error('no live revision');
    const warnings = Array.from({ length: Number(count) }, (_, i) => ({ code: 'CDN_PURGE_FAILED' as const, message: `warning ${String(i + 1)}` }));
    live = { ...live, live: { ...live.live, warnings } };
  });

  given(/^a publish (\d+) started by "(.*)" is running$/, (number: string, by: string) => {
    live = { ...live, running: { number: Number(number), startedBy: by, startedAt: '2026-12-11T10:00:00.000Z', releasesAt: '2026-12-11T10:10:00.000Z' } };
  });

  given(
    /^the CMS has the user "(.*)" as "(.*)", active, and "(.*)" as "(.*)", removed$/,
    (activeEmail: string, activeRole: Role, removedEmail: string, removedRole: Role) => {
      people.set(activeEmail, { userId: 'u-editor', role: activeRole, active: true });
      people.set(removedEmail, { userId: 'u-removed', role: removedRole, active: false });
    },
  );

  given(/^the CMS has the languages "(.*)"$/, (codes: string) => {
    languages = new Set(codes.split(','));
  });

  given(/^the preview fails with a (\d+) "(.*)" "(.*)"$/, (status: string, code: string, message: string) => {
    preview = () => Promise.reject(new AppError(Number(status), code, message));
  });

  given('the preview fails unexpectedly', () => {
    preview = () => Promise.reject(new Error('disk on fire'));
  });

  when(/^the tool is called with (.*)$/, async (json: string) => {
    const service: Pick<RevisionsService, 'status' | 'preview' | 'get'> = {
      status: () => Promise.resolve(live),
      preview: () => preview(),
      get: (number) => {
        if (live.live?.number !== number) return Promise.reject(new Error(`no revision ${String(number)}`));
        const detail: RevisionDetail = { ...live.live, error: null, files };
        return Promise.resolve(detail);
      },
    };
    const registry = createMcpRegistry({ resolvePrincipal: () => Promise.resolve(null), logger: createLogger({ level: 'error', write: () => undefined }) });
    registry.register(
      revisionsTools({
        service,
        personOf: (email) => Promise.resolve(people.get(email)),
        languageExists: (code) => Promise.resolve(languages.has(code)),
      }),
    );
    result = await registry.callTool(caller, 'revisions_get_status', JSON.parse(json));
  });

  then(/^the answer "(.*)" is (.*)$/, (dotted: string, json: string) => {
    expect(pick(answer(), dotted)).toEqual(JSON.parse(json));
  });

  then(/^the answer "(.*)" has (\d+) items?$/, (dotted: string, count: string) => {
    expect(pick(answer(), dotted)).toHaveLength(Number(count));
  });

  then(/^every "(.*)" in the answer "(.*)" is "(.*)"$/, (field: string, dotted: string, value: string) => {
    const rows = pick(answer(), dotted) as Record<string, unknown>[];
    expect(rows.length).toBeGreaterThan(0);
    for (const row of rows) expect(row[field]).toBe(value);
  });

  then(/^the answer has no "(.*)" anywhere$/, (text: string) => {
    expect(JSON.stringify(answer())).not.toContain(text);
  });

  then(/^the call fails with "(.*)"$/, (code: string) => {
    expect(result).toMatchObject({ isError: true, code });
  });

  then(/^the failure message includes "(.*)"$/, (text: string) => {
    expect(result?.isError === true ? result.message : '').toContain(text);
  });
};

autoBindSteps([loadFeature(featurePath(__dirname, 'revisions.tools.service.feature'))], [steps]);
