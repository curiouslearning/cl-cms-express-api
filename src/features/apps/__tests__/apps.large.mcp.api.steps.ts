import { autoBindSteps, loadFeature, type StepDefinitions } from 'jest-cucumber';
import { FTM_APP_ID, ftmEnglishStarterFixture } from '@/features/apps';
import { DEFAULT_MAX_RESULT_BYTES, type TokenPermission } from '@/features/mcp';
import { mintToken, type TokenOwner } from '@test/support/mcp-token-fixture';
import { as, createTestContext, featurePath, type TestContext } from '@test/support/test-app';
import { request } from '@test/support/test-server';

// A 1 MB create and 15 reads of it, or a 4 MB create and a 2 MB change: on Postgres longer than the 20 s default.
jest.setTimeout(60_000);

const MB = 1024 * 1024;
const jsonBytes = (value: unknown): number => Buffer.byteLength(JSON.stringify(value), 'utf8');

interface Read {
  path: string;
  truncated: boolean;
  bytes: number;
  limitBytes: number;
}

const steps: StepDefinitions = ({ given, when, then }) => {
  let ctx: TestContext;
  let bearer = '';
  let document: Record<string, unknown> = {};
  let created: Record<string, unknown> = {};
  let rebuilt: unknown;
  let reads: Read[] = [];
  let refusal: { code?: string; message?: string } | undefined;

  beforeEach(async () => {
    ctx = createTestContext();
    await ctx.ready;
    reads = [];
  });

  afterEach(async () => {
    await ctx.dispose();
  });

  /** One `tools/call` over HTTP, as a client sends it: its structured result, or the tool error's code and message. */
  const send = async (name: string, args: Record<string, unknown>): Promise<{ result?: Record<string, unknown>; error?: { code?: string; message?: string } }> => {
    const response = await request(ctx.server)
      .post('/api/mcp')
      .set('Authorization', bearer)
      .set('Accept', 'application/json, text/event-stream')
      .set('Content-Type', 'application/json')
      .send(JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'tools/call', params: { name, arguments: args } }));
    expect(response.status).toBe(200);
    const result = (response.body as { result?: { isError?: boolean; structuredContent?: Record<string, unknown>; content?: { text: string }[] } }).result;
    if (result?.isError === true) return { error: JSON.parse(result.content?.[0]?.text ?? '{}') as { code?: string; message?: string } };
    return { result: result?.structuredContent ?? {} };
  };

  /** As `send`, but a tool error fails the step. */
  const call = async (name: string, args: Record<string, unknown>): Promise<Record<string, unknown>> => {
    const { result, error } = await send(name, args);
    if (error) throw new Error(`${name} failed: ${error.code ?? ''} ${error.message ?? ''}`);
    return result ?? {};
  };

  /** A level of the starter's first level's puzzles, repeated to about `bytes`. */
  const levelOf = (bytes: number, number: number): Record<string, unknown> => {
    const first = (ftmEnglishStarterFixture()['Levels'] as { LevelMeta: Record<string, unknown>; Puzzles: Record<string, unknown>[] }[])[0];
    if (!first) throw new Error('The starter levels have no level');
    const puzzles = Math.ceil(bytes / jsonBytes(first.Puzzles)) * first.Puzzles.length;
    return {
      LevelMeta: { ...first.LevelMeta, LevelNumber: number },
      Puzzles: Array.from({ length: puzzles }, (_p, i) => ({ ...first.Puzzles[i % first.Puzzles.length], SegmentNumber: i })),
    };
  };

  /** The value at `path`, read whole, or put together from the parts its outline names (what a client does). */
  const readBack = async (path: string): Promise<unknown> => {
    // A token's new document is a proposed document, read as its draft (Git Issue #120).
    const result = await call('app_contents_get', { appId: FTM_APP_ID, contentId: created['id'], path, draft: true });
    const read: Read = { path, truncated: result['truncated'] === true, bytes: Number(result['bytes']), limitBytes: Number(result['limitBytes']) };
    reads.push(read);
    if (!read.truncated) return result['data'];
    const outline = result['outline'] as { path: string; key: string }[];
    expect(outline).toHaveLength(Number(result['count']));
    if (result['type'] === 'array') {
      const items: unknown[] = [];
      for (const entry of outline) items.push(await readBack(entry.path));
      return items;
    }
    const object: Record<string, unknown> = {};
    for (const entry of outline) object[entry.key] = await readBack(entry.path);
    return object;
  };

  given(/^an? "(upload|edit)" token owned by an? "(admin|user|contributor)"$/, async (permission: TokenPermission, owner: TokenOwner) => {
    bearer = `Bearer ${(await mintToken(ctx, permission, owner)).raw}`;
  });

  given(/^a document of at least (\d+) MB built from the starter levels, with (\d+) levels under the read limit$/, (mb: string, count: string) => {
    const perLevel = Math.ceil((Number(mb) * MB) / Number(count));
    const levels = Array.from({ length: Number(count) }, (_, level) => levelOf(perLevel, level));
    document = { ...ftmEnglishStarterFixture(), Levels: levels };
    expect(jsonBytes(document)).toBeGreaterThanOrEqual(Number(mb) * MB);
    for (const level of levels) expect(jsonBytes(level)).toBeLessThanOrEqual(DEFAULT_MAX_RESULT_BYTES);
  });

  when('I create it over HTTP with app_contents_create', async () => {
    created = await call('app_contents_create', { appId: FTM_APP_ID, name: 'English – 1 MB', language: 'en', data: document });
  });

  when('I try to create it over HTTP with app_contents_create', async () => {
    refusal = (await send('app_contents_create', { appId: FTM_APP_ID, name: 'English – too big', language: 'en', data: document })).error;
  });

  when(/^I try to replace "(.*)" over HTTP with a level of about (\d+) MB$/, async (path: string, mb: string) => {
    const value = levelOf(Number(mb) * MB, 0);
    refusal = (await send('app_contents_update', { appId: FTM_APP_ID, contentId: created['id'], path, value })).error;
  });

  then(/^the tool refused it with "(.*)" saying "(.*)"$/, (code: string, text: string) => {
    expect(refusal?.code).toBe(code);
    expect(refusal?.message).toContain(text);
  });

  then('REST refuses the same document as too large', async () => {
    const response = await as(ctx.server, 'admin')
      .post(`/api/apps/${FTM_APP_ID}/contents`)
      .send({ name: 'English – too big', langCode: 'en', data: document });
    expect(response.status).toBe(413);
  });

  then(/^FTM still has (\d+) documents?$/, async (count: string) => {
    const response = await as(ctx.server, 'admin').get(`/api/apps/${FTM_APP_ID}/contents`);
    expect((response.body as unknown[]).length).toBe(Number(count));
  });

  then(/^the document still has (\d+) versions?$/, async (count: string) => {
    const response = await as(ctx.server, 'admin').get(`/api/apps/${FTM_APP_ID}/contents/${String(created['id'])}/versions`);
    expect((response.body as unknown[]).length).toBe(Number(count));
  });

  then('the create answered without the document, giving its size', () => {
    expect(created).not.toHaveProperty('data');
    expect(created['bytes']).toBe(jsonBytes(document));
  });

  then('REST holds the whole document', async () => {
    const response = await as(ctx.server, 'admin').get(`/api/apps/${FTM_APP_ID}/contents/${String(created['id'])}?draft=true`);
    expect(response.status).toBe(200);
    expect((response.body as { data: unknown }).data).toEqual(document);
  });

  when('I read it back over HTTP with app_contents_get, following the outlines', async () => {
    rebuilt = await readBack('');
  });

  then('the parts put together equal the document', () => {
    expect(rebuilt).toEqual(document);
  });

  then(/^it took (\d+) reads, (\d+) of them outlines$/, (total: string, outlines: string) => {
    expect(reads).toHaveLength(Number(total));
    expect(reads.filter((r) => r.truncated).map((r) => r.path)).toHaveLength(Number(outlines));
  });

  then('every part that came back whole was at most the read limit', () => {
    for (const read of reads.filter((r) => !r.truncated)) expect(read.bytes).toBeLessThanOrEqual(read.limitBytes);
    expect(reads.every((r) => r.limitBytes === DEFAULT_MAX_RESULT_BYTES)).toBe(true);
  });
};

autoBindSteps([loadFeature(featurePath(__dirname, 'apps.large.mcp.feature'))], [steps]);
