import { autoBindSteps, loadFeature, type StepDefinitions } from 'jest-cucumber';
import { featurePath } from '@test/support/test-app';
import { createMcpRegistry, type ToolContext, type ToolResult } from '@/features/mcp';
import { createLogger } from '@/shared/http/logging';
import type { GameApp } from '../mcp/requirements.gaps';
import { requirementsTools } from '../mcp/requirements.tools';
import type { RequirementsService } from '../requirements.service';
import type { CheckedRule, CheckResult } from '../requirements.types';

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

const audio = { type: 'audioRequired', severity: 'blocking', measured: null } as const;
const tooLong = { type: 'maxTextLength', severity: 'warning', measured: 3 } as const;

const rule = (key: string, assetType: CheckedRule['assetType'], status: CheckedRule['status'], short: number, failures: CheckedRule['failures']): CheckedRule => ({
  key,
  label: key,
  assetType,
  needed: 5,
  allMustPass: false,
  matching: 5 - short + failures.length,
  passing: 5 - short,
  short,
  status,
  failures,
  origin: 'engine',
  replaces: false,
  note: null,
});

const steps: StepDefinitions = ({ given, when, then }) => {
  let check: CheckResult;
  let apps: Map<string, GameApp>;
  let asked: [string, string][];
  let result: ToolResult | undefined;

  beforeEach(() => {
    apps = new Map();
    asked = [];
    result = undefined;
  });

  const answer = (): unknown => {
    if (result === undefined || result.isError === true) throw new Error(`expected an answer, got ${JSON.stringify(result)}`);
    return result.structuredContent;
  };

  given(/^the check of "(.*)" book "(.*)" in "(.*)" answers "(.*)" with those four rules$/, (engine: string, book: string, lang: string, status: CheckResult['status']) => {
    check = {
      engineSlug: engine,
      coreSlug: book,
      languageCode: lang,
      engineList: { revision: null, source: 'built-in' },
      coreList: null,
      status,
      rules: [
        rule('letters', 'grapheme', 'blocking', 3, [
          { id: 'id-a', key: 'a', text: 'a', failed: [audio, tooLong] },
          { id: 'id-b', key: 'b', text: 'b', failed: [audio] },
        ]),
        rule('letters-long', 'grapheme', 'warnings', 0, [{ id: 'id-a', key: 'a', text: 'a', failed: [tooLong] }]),
        rule('words', 'word', 'complete', 0, []),
        rule('sounds', 'phoneme', 'blocking', 2, []),
      ],
    };
  });

  given(/^"(.*)" has the app "(.*)", state "(.*)", not visible, with the problem "missing-book-pack"$/, (lang: string, appKey: string, state: GameApp['state']) => {
    apps.set(`${lang}|${appKey}`, { appKey, appId: `${appKey}::${lang}`, state, visible: false, problems: [{ code: 'missing-book-pack', bookSlug: 'the-cat' } as GameApp['problems'][number]] });
  });

  when(/^the tool is called with (.*)$/, async (json: string) => {
    const service: Pick<RequirementsService, 'get' | 'check'> = {
      get: () => Promise.reject(new Error('not used')),
      check: (scope) => Promise.resolve({ ...check, engineSlug: scope.engineSlug, coreSlug: scope.coreSlug }),
    };
    const registry = createMcpRegistry({ resolvePrincipal: () => Promise.resolve(null), logger: createLogger({ level: 'error', write: () => undefined }) });
    registry.register(
      requirementsTools(service, {
        appOf: (lang, appKey) => {
          asked.push([lang, appKey]);
          return Promise.resolve(apps.get(`${lang}|${appKey}`));
        },
      }),
    );
    result = await registry.callTool(caller, 'requirements_list_missing', JSON.parse(json));
  });

  then(/^the answer "(.*)" is (.*)$/, (dotted: string, json: string) => {
    expect(pick(answer(), dotted)).toEqual(JSON.parse(json));
  });

  then(/^the answer "(.*)" has (\d+) items?$/, (dotted: string, count: string) => {
    expect(pick(answer(), dotted)).toHaveLength(Number(count));
  });

  then(/^the answer "(.*)" lists the keys "(.*)"$/, (dotted: string, keys: string) => {
    expect((pick(answer(), dotted) as { key: string }[]).map((row) => row.key)).toEqual(keys.split(','));
  });

  then(/^the app was asked for "(.*)" and "(.*)"$/, (lang: string, appKey: string) => {
    expect(asked).toEqual([[lang, appKey]]);
  });
};

autoBindSteps([loadFeature(featurePath(__dirname, 'requirements.gaps.service.feature'))], [steps]);
