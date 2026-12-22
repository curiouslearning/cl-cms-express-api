import { autoBindSteps, loadFeature, type StepDefinitions } from 'jest-cucumber';
import { featurePath } from '@test/support/test-app';
import { createMcpRegistry, type McpRegistry, type ToolContext, type ToolResult } from '@/features/mcp';
import { ConflictError, ServiceUnavailableError } from '@/shared/http/errors';
import { CorruptStateError } from '@/shared/state-machine';
import { createLogger } from '@/shared/http/logging';
import type { LanguagesRepository } from '../languages.repository';
import { createMockLanguagesRepository } from '../languages.repository.mock';
import { languagesTools } from '../mcp/languages.tools';

const editor: ToolContext = {
  user: { id: 'c2000000-0000-4000-8000-000000000001', email: 'editor@example.org', role: 'user', credential: 'bearer' },
  role: 'user',
  ownerRole: 'user',
  tokenId: 'token-1',
  permission: 'edit',
  publicBase: 'https://api.example.org',
  ownerKey: 'editor@example.org',
  touched: () => undefined,
};

const steps: StepDefinitions = ({ given, when, then }) => {
  let repository: LanguagesRepository;
  let seed: () => Promise<{ words: number; sentences: number }>;
  let registry: McpRegistry;
  let lines: Record<string, unknown>[];
  let result: ToolResult | undefined;
  let seedCalls: number;

  beforeEach(() => {
    repository = createMockLanguagesRepository();
    lines = [];
    seed = () => Promise.resolve({ words: 0, sentences: 0 });
    result = undefined;
    seedCalls = 0;
  });

  const failure = () => {
    if (!result?.isError) throw new Error(`expected an error, got ${JSON.stringify(result)}`);
    return result;
  };

  given(/^the template seeding fails with a conflict "(.*)"$/, (message: string) => {
    seed = () => Promise.reject(new ConflictError(message));
  });
  given(/^the template seeding fails with a (ServiceUnavailableError|CorruptStateError)$/, (kind: string) => {
    const error = kind === 'ServiceUnavailableError' ? new ServiceUnavailableError() : new CorruptStateError('language "en"', 'bogus');
    seed = () => Promise.reject(error);
  });
  given('the template seeding fails unexpectedly', () => {
    seed = () => Promise.reject(new Error('disk on fire'));
  });

  when(/^an editor calls languages_create for "(.*)" with seedFromTemplate (true|false)$/, async (code: string, flag: string) => {
    const logger = createLogger({ level: 'debug', write: (line) => lines.push(JSON.parse(line) as Record<string, unknown>) });
    registry = createMcpRegistry({ resolvePrincipal: () => Promise.resolve(null), logger });
    registry.register(languagesTools({ repository, listLangContent: () => Promise.resolve([]), seedFromTemplate: () => {
          seedCalls += 1;
          return seed();
        } }));
    result = await registry.callTool(editor, 'languages_create', { code, displayName: 'German', seedFromTemplate: flag === 'true' });
  });

  then(/^the call should fail with "(.*)"$/, (code: string) => {
    expect(failure().code).toBe(code);
  });
  then(/^the failure message should include "(.*)"$/, (text: string) => {
    expect(failure().message).toContain(text);
  });
  then(/^the seeding port should have been called (\d+) times?$/, (count: string) => {
    expect(seedCalls).toBe(Number(count));
  });
  then(/^the failure message should be "(.*)"$/, (text: string) => {
    expect(failure().message).toBe(text);
  });
  then(/^the failure message should not include "(.*)"$/, (text: string) => {
    expect(failure().message).not.toContain(text);
  });
  then(/^the cause should be logged at error level for "(.*)"$/, (tool: string) => {
    expect(lines.filter((line) => line['level'] === 'error' && line['msg'] === 'mcp tool failed')).toEqual([
      expect.objectContaining({ tool, tokenId: 'token-1' }),
    ]);
  });
  then(/^the language "(.*)" should exist as a "(.*)"$/, async (code: string, status: string) => {
    expect((await repository.findByCode(code))?.status).toBe(status);
  });
  then(/^the write log line should carry the language code "(.*)" with ok (true|false)$/, (code: string, ok: string) => {
    expect(lines.filter((line) => line['msg'] === 'mcp tool write')).toEqual([
      expect.objectContaining({ tool: 'languages_create', tokenId: 'token-1', languageCode: code, ok: ok === 'true' }),
    ]);
  });
  let listed: readonly { name: string; inputSchema: unknown }[] = [];

  when('an editor lists the tools', () => {
    const tools = createMcpRegistry({ resolvePrincipal: () => Promise.resolve(null), logger: createLogger({ level: 'error', write: () => undefined }) });
    tools.register(languagesTools({ repository, listLangContent: () => Promise.resolve([]), seedFromTemplate: () => seed() }));
    listed = tools.listTools(editor);
  });

  /** One property of a listed tool's input schema, as an MCP client reads it. */
  const inputProperty = (tool: string, field: string): Record<string, unknown> | undefined =>
    (listed.find((entry) => entry.name === tool)?.inputSchema as { properties?: Record<string, Record<string, unknown>> } | undefined)?.properties?.[field];

  then(/^the input schema of "(.*)" should give "(.*)" no default$/, (tool: string, field: string) => {
    const property = inputProperty(tool, field);
    expect(property).toBeDefined();
    expect(property).not.toHaveProperty('default');
  });
  then(/^the input schema of "(.*)" should describe "(.*)" with "(.*)"$/, (tool: string, field: string, text: string) => {
    expect(String(inputProperty(tool, field)?.['description'])).toContain(text);
  });
  then('the call should succeed with seeded null', () => {
    expect(result?.isError).not.toBe(true);
    expect((result as { structuredContent?: { seeded?: unknown } }).structuredContent?.seeded).toBeNull();
  });
};

autoBindSteps([loadFeature(featurePath(__dirname, 'languages.tools.service.feature'))], [steps]);
