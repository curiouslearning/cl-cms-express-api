import { randomUUID } from 'node:crypto';
import { autoBindSteps, loadFeature, type StepDefinitions } from 'jest-cucumber';
import { createMcpRegistry, type McpRegistry, type ToolContext, type ToolResult } from '@/features/mcp';
import { createLogger } from '@/shared/http/logging';
import { featurePath } from '@test/support/test-app';
import { libraryTools } from '../index';
import { defineForm } from '../mcp/library.references';
import type { LibraryToolDeps, PhonicsToolPort } from '../mcp/library.tool-support';

const ctx: ToolContext = {
  user: { id: 'c2000000-0000-4000-8000-000000000001', email: 'admin@example.org', role: 'admin', credential: 'bearer' },
  role: 'admin',
  ownerRole: 'admin',
  tokenId: 'token-1',
  permission: 'edit',
  publicBase: 'https://api.example.org',
  ownerKey: 'admin@example.org',
  touched: () => undefined,
};

const stub = (partial: object): never => partial as never;

const steps: StepDefinitions = ({ given, when, then }) => {
  let soundId: string;
  let graphemeListings: number;
  let created: { segments: readonly string[] } | undefined;
  let plain: McpRegistry;
  let extended: McpRegistry;
  let current: McpRegistry;
  let result: ToolResult | undefined;

  const phonicsPort = (): PhonicsToolPort => {
    const port = {
      listGraphemes: () => {
        graphemeListings += 1;
        return Promise.resolve([
          {
            id: randomUUID(),
            languageCode: 'en',
            text: 'b',
            notes: '',
            hasImage: false,
            sounds: [{ id: soundId, graphemeId: 'g', phoneme: { id: 'p', label: 'b', ipa: null }, hasAudio: false, publicAudioUrl: null, sortOrder: 0 }],
            createdAt: '',
            updatedAt: '',
          },
        ]);
      },
      listPhonemes: () => Promise.resolve([]),
      createWord: (input: { languageCode: string; text: string; segments: readonly string[] }) => {
        created = { segments: input.segments };
        return Promise.resolve({
          id: randomUUID(),
          languageCode: input.languageCode,
          text: input.text,
          gloss: null,
          tags: [],
          hasAudio: false,
          publicAudioUrl: null,
          segments: input.segments.map((id, position) => ({
            position,
            sound: { id, graphemeId: 'g', graphemeText: 'b', phoneme: { id: 'p', label: 'b', ipa: null }, hasAudio: false, publicAudioUrl: null, sortOrder: 0 },
          })),
          createdAt: '',
          updatedAt: '',
        });
      },
    };
    return stub(port);
  };

  const build = (withForm: boolean): McpRegistry => {
    const registry = createMcpRegistry({ resolvePrincipal: () => Promise.resolve(null), logger: createLogger({ level: 'error', write: () => undefined }) });
    const deps: LibraryToolDeps = {
      library: stub({ read: {}, syllableMedia: {}, sentenceMedia: {}, syllables: { list: () => Promise.resolve([]) }, sentences: { list: () => Promise.resolve([]) } }),
      phonics: phonicsPort(),
      listAssets: () => Promise.resolve([]),
      upsert: stub({}),
      languageExists: () => Promise.resolve(true),
      findAssetByKey: () => Promise.resolve(undefined),
      findAssetById: (id) => Promise.resolve({ id, key: `en.word.${id}`, type: 'word', languageCode: 'en' }),
      ...(withForm
        ? {
            extraReferenceForms: [
              {
                slot: 'word.segment',
                form: defineForm({
                  name: 'initial:<grapheme>',
                  kind: 'graphemes',
                  accepts: (value) => typeof value === 'string' && value.startsWith('initial:'),
                  resolve: (value, data) => {
                    const sound = data.find((g) => g.text === String(value).slice('initial:'.length))?.sounds[0];
                    return sound ? { kind: 'resolved', id: sound.id } : undefined;
                  },
                }),
              },
            ],
          }
        : {}),
    };
    registry.register(libraryTools(deps));
    return registry;
  };

  beforeEach(() => {
    soundId = randomUUID();
    graphemeListings = 0;
    created = undefined;
    result = undefined;
  });

  given('the library tools over a fake phonics service that knows the grapheme "b" with one sound', () => {
    plain = build(false);
    current = plain;
  });
  given('the same tools with the made-up reference form "initial:<grapheme>" registered for word segments', () => {
    extended = build(true);
    current = extended;
  });

  when(/^an edit token creates the word "(.*)" with the segments (.*)$/, async (text: string, json: string) => {
    graphemeListings = 0;
    result = await current.callTool(ctx, 'library_create_asset', { type: 'word', language: 'en', text, segments: JSON.parse(json) as unknown });
  });
  when(/^an edit token creates the word "(.*)" with (\d+) segments of mixed forms$/, async (text: string, n: string) => {
    graphemeListings = 0;
    const segments = Array.from({ length: Number(n) }, (_, i) => ['initial:b', 'b', { grapheme: 'b' }, soundId][i % 4]);
    result = await current.callTool(ctx, 'library_create_asset', { type: 'word', language: 'en', text, segments });
  });

  then(/^the call should fail with "(.*)"$/, (code: string) => {
    expect(result).toMatchObject({ isError: true, code });
  });
  then(/^the error message should include "(.*)"$/, (text: string) => {
    expect((result as { message?: string } | undefined)?.message).toContain(text);
  });
  then('the call should succeed', () => {
    expect(result).toBeDefined();
    expect(result?.isError).not.toBe(true);
  });
  then('the phonics service should have been given the sound id of "b" as the only segment', () => {
    expect(created?.segments).toEqual([soundId]);
  });
  then('the phonics service should have been given the sound id of "b" for every segment', () => {
    expect(created?.segments).toEqual([soundId, soundId]);
  });
  then('the phonics service should have listed the graphemes once', () => {
    expect(graphemeListings).toBe(1);
    expect(created?.segments).toHaveLength(80);
    expect(new Set(created?.segments)).toEqual(new Set([soundId]));
  });
  then('both tool lists should have the same tool names', () => {
    expect(extended.listTools(ctx).map((t) => t.name)).toEqual(plain.listTools(ctx).map((t) => t.name));
  });
  then(/^both "(.*)" input schemas should be identical$/, (name: string) => {
    const schema = (registry: McpRegistry): unknown => registry.listTools(ctx).find((t) => t.name === name)?.inputSchema;
    expect(schema(extended)).toEqual(schema(plain));
  });
};

autoBindSteps([loadFeature(featurePath(__dirname, 'library.words.service.feature'))], [steps]);
