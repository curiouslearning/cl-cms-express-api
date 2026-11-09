import { autoBindSteps, loadFeature, type StepDefinitions } from 'jest-cucumber';
import { z } from 'zod';
import { createMcpRegistry, type McpRegistry, type ToolContext, type ToolResult } from '@/features/mcp';
import { ReferencedError } from '@/shared/http/errors';
import { createLogger } from '@/shared/http/logging';
import { featurePath } from '@test/support/test-app';
import { libraryTools } from '../index';
import { defineAdapter, type AssetTypeAdapter } from '../mcp/asset-types/adapter';
import type { LibraryToolDeps, RegistryAsset } from '../mcp/library.tool-support';

/** A partial object standing in for a service the scenario never reaches. */
const stub = (partial: object): never => partial as never;

const ctx = (): ToolContext => ({
  user: { email: 'admin@example.org', role: 'admin', credential: 'bearer' },
  role: 'admin',
  tokenId: 'token-1',
  permission: 'edit',
  publicBase: 'https://api.example.org',
  ownerKey: 'admin@example.org',
  touched: () => undefined,
});

const steps: StepDefinitions = ({ given, when, then }) => {
  let store: Map<string, RegistryAsset>;
  let serial: number;
  let refuseDelete: boolean;
  let malformed: boolean;
  let withRune: McpRegistry;
  let withoutRune: McpRegistry;
  let listed: string[];
  let result: ToolResult | undefined;
  let logLines: Record<string, unknown>[];

  const rune = (): AssetTypeAdapter =>
    defineAdapter({
      type: 'rune',
      createFields: { glyph: z.string().min(1).max(10) },
      updateFields: { glyph: z.string().min(1).max(10).optional() },
      viewFields: { id: z.string(), languageCode: z.string(), glyph: z.string() },
      create: (_c, language, input) => {
        serial += 1;
        const id = `fake-${String(serial)}`;
        store.set(id, { id, key: `${language}.rune.${id}`, type: 'rune' as RegistryAsset['type'], languageCode: language });
        const view = malformed ? ({ id, languageCode: language } as unknown as { id: string; languageCode: string; glyph: string }) : { id, languageCode: language, glyph: input.glyph };
        return Promise.resolve({ id, view });
      },
      update: (_c, { id }, input) => Promise.resolve({ id, languageCode: 'en', glyph: input.glyph ?? 'ᚠ' }),
      remove: (_c, id) => {
        if (refuseDelete) return Promise.reject(new ReferencedError('This rune', 2));
        store.delete(id);
        return Promise.resolve();
      },
    });

  const registryWith = (extra: AssetTypeAdapter[]): McpRegistry => {
    const registry = createMcpRegistry({
      resolvePrincipal: () => Promise.resolve(null),
      logger: createLogger({ level: 'debug', write: (line) => logLines.push(JSON.parse(line) as Record<string, unknown>) }),
    });
    const deps: LibraryToolDeps = {
      library: stub({
        read: {
          usages: () =>
            Promise.resolve([
              { appId: 'a1', appName: 'Game', contentId: 'c1', contentName: 'Level 1', langCode: 'en', active: true, references: [{ path: 'x', type: 'word', id: 'w1' }] },
            ]),
        },
        syllableMedia: {},
        sentenceMedia: {},
      }),
      phonics: stub({}),
      listAssets: () => Promise.resolve([]),
      upsert: stub({}),
      languageExists: () => Promise.resolve(true),
      findAssetByKey: (key) => Promise.resolve([...store.values()].find((row) => row.key === key)),
      findAssetById: (id) => Promise.resolve(store.get(id)),
      extraAdapters: extra,
    };
    registry.register(libraryTools(deps));
    return registry;
  };

  beforeEach(() => {
    store = new Map();
    serial = 0;
    refuseDelete = false;
    malformed = false;
    result = undefined;
    logLines = [];
  });

  given(/^the library tools with the built-in adapters and one made-up adapter for the type "rune"$/, () => {
    withRune = registryWith([rune()]);
    withoutRune = registryWith([]);
  });
  given(/^the made-up adapter refuses deletes because 2 contents use the asset, listed by the usages service$/, () => {
    refuseDelete = true;
  });
  given('the made-up adapter returns a view without its glyph', () => {
    malformed = true;
  });

  when('the tools are listed for an edit token', () => {
    listed = withRune.listTools(ctx()).map((t) => t.name);
  });
  when(/^an edit token calls "(.*)" with (.*)$/, async (name: string, json: string) => {
    result = await withRune.callTool(ctx(), name, JSON.parse(json));
  });

  const content = (): Record<string, unknown> => {
    if (!result || result.isError === true) throw new Error(`expected success, got ${JSON.stringify(result)}`);
    return result.structuredContent as Record<string, unknown>;
  };

  then('the tool names should be the same as without the made-up adapter', () => {
    expect(listed.sort()).toEqual(withoutRune.listTools(ctx()).map((t) => t.name).sort());
  });
  then(/^the "type" choices of "(.*)" should include "(.*)"$/, (tool: string, choice: string) => {
    const schema = withRune.listTools(ctx()).find((t) => t.name === tool)?.inputSchema;
    expect(JSON.stringify(schema)).toContain(`"${choice}"`);
  });
  then(/^the call should succeed with the field "(.*)" equal to "(.*)"$/, (field: string, value: string) => {
    expect(content()[field]).toBe(value);
  });
  then(/^the call should succeed with the field "(.*)" equal to true$/, (field: string) => {
    expect(content()[field]).toBe(true);
  });
  then(/^the field "(.*)" should equal "(.*)"$/, (field: string, value: string) => {
    expect(content()[field]).toBe(value);
  });
  then(/^the call should fail with "(.*)"$/, (code: string) => {
    expect(result).toMatchObject({ isError: true, code });
  });
  then(/^the failure details should include the usage of the content "(.*)" and the count (\d+)$/, (name: string, count: string) => {
    const details = (result as { details?: { contentCount?: number; usages?: { contentName: string }[] } }).details;
    expect(details?.contentCount).toBe(Number(count));
    expect(details?.usages?.map((u) => u.contentName)).toEqual([name]);
  });
  then(/^the write log should list the asset "(.*)"$/, (id: string) => {
    const line = logLines.find((l) => l['msg'] === 'mcp tool write');
    expect(line?.['assetIds']).toEqual([id]);
  });
};

autoBindSteps([loadFeature(featurePath(__dirname, 'library.adapters.service.feature'))], [steps]);
