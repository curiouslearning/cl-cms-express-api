import { autoBindSteps, loadFeature, type StepDefinitions } from 'jest-cucumber';
import type { ToolContext, ToolModule } from '@/features/mcp';
import { featurePath } from '@test/support/test-app';
import { appsTools, type AppsToolsDeps } from '../mcp/apps.tools';

const APP = '40000000-0000-4000-8000-000000000001';
const CONTENT = '50000000-0000-4000-8000-000000000001';

/** One valid (already parsed) input per tool; a tool added later without one fails the scenario. */
const INPUTS: Record<string, Record<string, unknown>> = {
  apps_list: {},
  apps_get_schema: { appId: APP },
  app_contents_list: { appId: APP },
  app_contents_get: { appId: APP, contentId: CONTENT },
  app_contents_create: { appId: APP, name: 'Guard', language: 'en', data: { title: 'Guard' } },
  app_contents_update: { appId: APP, contentId: CONTENT, path: '/title', value: 'Guarded' },
  app_contents_delete: { appId: APP, contentId: CONTENT },
  app_contents_prepare_version: { appId: APP, contentId: CONTENT, schemaRevision: 1 },
  app_contents_resolve: { appId: APP, contentId: CONTENT },
  app_contents_copy_to_language: { appId: APP, contentId: CONTENT, language: 'fr' },
};

/** What every recorded method answers: enough of a document for any handler. */
const ANSWER = { id: CONTENT, data: { title: 'Guard' }, version: { id: '70000000-0000-4000-8000-000000000001' }, content: null };

/** A service whose every method is recorded under `calls` and answers `ANSWER`. */
const recording = (calls: string[]): unknown =>
  new Proxy(
    {},
    {
      get: (_target, method) =>
        typeof method === 'string'
          ? (): Promise<unknown> => {
              calls.push(method);
              return Promise.resolve(structuredClone(ANSWER));
            }
          : undefined,
    },
  );

const CTX = {
  user: { email: 'editor@example.org', role: 'user', credential: 'bearer' },
  role: 'user',
  tokenId: 'guard-token',
  permission: 'edit',
  publicBase: 'https://api.example.org',
  ownerKey: 'editor@example.org',
  touched: () => undefined,
} as unknown as ToolContext;

const steps: StepDefinitions = ({ given, when, then }) => {
  let module: ToolModule;
  let calls: string[] = [];
  const perTool = new Map<string, string[]>();

  given('the gameplay data tools on services that record each call', () => {
    calls = [];
    perTool.clear();
    const deps = { apps: recording(calls), versions: recording(calls), maxResultBytes: 262_144, maxDocumentBytes: 5_242_880 } as unknown as AppsToolsDeps;
    module = appsTools(deps);
  });

  when('each of the tools is called once', async () => {
    for (const tool of module.tools) {
      const input = INPUTS[tool.name];
      if (input === undefined) throw new Error(`No input for ${tool.name}: add one to INPUTS`);
      const before = calls.length;
      await tool.handler(CTX, input);
      perTool.set(tool.name, calls.slice(before));
    }
  });

  then('each tool called at least one service method', () => {
    expect([...perTool].filter(([, methods]) => methods.length === 0).map(([name]) => name)).toEqual([]);
    expect(perTool.size).toBe(Object.keys(INPUTS).length);
  });

  then(/^none of the admin methods was called: "(.*)"$/, (names: string) => {
    expect(calls.filter((method) => names.split(',').includes(method))).toEqual([]);
  });

  then(/^every method called is one of "(.*)"$/, (names: string) => {
    expect(calls.filter((method) => !names.split(',').includes(method))).toEqual([]);
  });
};

autoBindSteps([loadFeature(featurePath(__dirname, 'apps.tools.guard.service.feature'))], [steps]);
