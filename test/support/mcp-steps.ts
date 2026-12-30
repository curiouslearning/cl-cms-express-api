import { autoBindSteps, loadFeature, type StepDefinitions } from 'jest-cucumber';
import { type ListedTool, type TokenPermission, type ToolContext, type ToolResult } from '@/features/mcp';
import { mintToken, registerProbeTool, type TokenOwner } from './mcp-token-fixture';
import { mkdtempSync, readdirSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { sql } from 'drizzle-orm';
import type { Test } from 'supertest';
import { MOCK_USER_HEADER, MOCK_USERS } from '@/features/users';
import { storedLanguageManifest } from './language-manifest';
import { NOT_RECORDED_TOOLS, RECORDED_WHEN_STORED_TOOLS } from '@/features/audit-log';
import { SAMPLE_UPLOADS, WRITE_SAMPLES } from './mcp-write-samples';
import { eventually, testDatabase } from './database';
import { as, createTestContext, featurePath, OWN_POOL_APPLICATION_NAME, type TestContext, type TestContextOptions } from './test-app';
import { request } from './test-server';
import { giveRole, removeUser } from './user-changes';
import { randomUUID } from 'node:crypto';
import type { ContentItemRecord } from '@/features/content-items';
import { languageAppOverridesFixtures, pickLiveVersion } from '@/features/language-apps';
import { iconPath, packManifestPath } from '@/features/v2-format';
import { childPointer, getAt, replaceAt } from '@/shared/json-pointer';
import { FTM_APP_ID, ftmDefinitionFixture, ftmSchemaFixture } from '@/features/apps';

/** Reads `a.b.0.c` out of a JSON value. */
const pick = (value: unknown, dotted: string): unknown =>
  dotted === '' ? value : dotted.split('.').reduce<unknown>((v, key) => (v as Record<string, unknown> | undefined)?.[key], value);

/** The first bytes of each kind of media file a scenario can send (the rest is filler). */
const MAGIC: Record<string, number[]> = {
  mpeg: [0x49, 0x44, 0x33, 0x04, 0, 0, 0, 0, 0, 0, 0, 0],
  wav: [0x52, 0x49, 0x46, 0x46, 0, 0, 0, 0, 0x57, 0x41, 0x56, 0x45],
  png: [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0, 0, 0],
  jpeg: [0xff, 0xd8, 0xff, 0xe0, 0, 0, 0, 0, 0, 0, 0, 0],
  webp: [0x52, 0x49, 0x46, 0x46, 0, 0, 0, 0, 0x57, 0x45, 0x42, 0x50],
  text: [0x68, 0x65, 0x6c, 0x6c, 0x6f, 0x20, 0x77, 0x6f, 0x72, 0x6c, 0x64, 0x21],
};

/**
 * Steps for scenarios that call MCP tools straight through the registry of a fully wired app (mock or Postgres),
 * with real tokens minted through `repos.mcpTokens`. Tools are registered in the scenario (probe tools), never in
 * production code.
 */
export const mcpSteps: StepDefinitions = ({ given, when, then }) => {
  let ctx: TestContext;
  let headers: string | null;
  let tool: ToolContext | null;
  let ownerEmail: string;
  let result: ToolResult | undefined;
  let listed: ListedTool[] | undefined;
  let rest: { status: number; body: unknown } | undefined;
  const remembered = new Map<string, string>();
  /** `{{name}}` in a JSON text becomes a remembered value (an id from a REST call or an earlier tool result). */
  const fill = (text: string): string => text.replace(/\{\{([^}]+)\}\}/g, (_m, name: string) => remembered.get(name) ?? `{{${name}}}`);

  /** Calls into the phonics repository since counting started (the repository object is wrapped once per context). */
  let phonicsCalls = 0;
  let uploadTemp: string | undefined;
  const callCounts = new Map<string, number>();

  beforeEach(async () => {
    ctx = createTestContext();
    await ctx.ready;
    phonicsCalls = 0;
    callCounts.clear();
    const repo = ctx.repositories.phonics as unknown as Record<string, unknown>;
    for (const name of Object.keys(repo)) {
      const original = repo[name];
      if (typeof original !== 'function') continue;
      repo[name] = (...args: unknown[]): unknown => {
        phonicsCalls += 1;
        return (original as (...a: unknown[]) => unknown).apply(repo, args);
      };
    }
    headers = null;
    tool = null;
    result = undefined;
    listed = undefined;
    rest = undefined;
    remembered.clear();
  });

  afterEach(async () => {
    await ctx.dispose();
    if (uploadTemp) rmSync(uploadTemp, { recursive: true, force: true });
    uploadTemp = undefined;
  });

  const authenticate = async (): Promise<ToolContext | null> => {
    tool = headers === null ? null : await ctx.mcp.authenticate({ get: (n) => (n.toLowerCase() === 'authorization' ? headers ?? undefined : undefined) }, { publicBase: 'https://api.example.org' });
    return tool;
  };

  given(/^an? "(upload|edit)" token owned by an? "(admin|user|contributor)"$/, async (permission: TokenPermission, owner: TokenOwner) => {
    const minted = await mintToken(ctx, permission, owner);
    ownerEmail = minted.ownerEmail;
    headers = `Bearer ${minted.raw}`;
  });

  /** Media payloads: `{{name}}` in a tool call becomes the base64 text. `size` bytes, the first ones are the type's magic number. */
  given(/^a base64 "(mpeg|wav|png|jpeg|webp|text)" payload(?: of (\d+) bytes)? remembered as "(.*)"$/, (kind: string, size: string | undefined, name: string) => {
    const head = MAGIC[kind] ?? [];
    const bytes = Buffer.alloc(Math.max(Number(size ?? 64), head.length), 7);
    Buffer.from(head).copy(bytes);
    remembered.set(name, bytes.toString('base64'));
  });

  /** Recreates the app with its upload temp folder inside a folder the scenario can look into (before any token is minted). */
  given('the upload temp folder is watched', async () => {
    await ctx.dispose();
    uploadTemp = mkdtempSync(path.join(tmpdir(), 'cl-mcp-watch-'));
    ctx = createTestContext({ uploadLimits: { tempRoot: uploadTemp } });
    await ctx.ready;
  });

  then('the upload temp folder is empty', () => {
    expect(uploadTemp ? readdirSync(uploadTemp) : ['(not watched)']).toEqual([]);
  });

  given(/^the token's owner is demoted to "(admin|user|contributor)"$/, async (role: 'admin' | 'user' | 'contributor') => {
    await giveRole(ctx.repositories.users, ownerEmail, role);
  });

  given(/^the token's owner is removed$/, async () => {
    await removeUser(ctx.repositories.users, ownerEmail);
  });

  given(/^a probe tool "(.*)" that requires "(read|upload|edit|admin)" and echoes its input$/, (name: string, requires: 'read' | 'upload' | 'edit' | 'admin') => {
    registerProbeTool(ctx, name, requires);
  });

  when(/^I list the tools$/, async () => {
    const c = await authenticate();
    listed = c ? ctx.mcp.listTools(c) : undefined;
  });

  when(/^I call the tool "(.*)" with (.*)$/, async (name: string, json: string) => {
    const c = await authenticate();
    result = c ? await ctx.mcp.callTool(c, name, JSON.parse(fill(json))) : undefined;
  });

  /** Dry-runs `input`, then applies it with the dry run's planHash (what a client that follows the tool's contract does). */
  const applyAfterDryRun = async (c: ToolContext, input: Record<string, unknown>): Promise<ToolResult> => {
    const dry = await ctx.mcp.callTool(c, 'library_upsert_assets', { ...input, dryRun: true });
    if (dry.isError === true) return dry;
    return ctx.mcp.callTool(c, 'library_upsert_assets', { ...input, dryRun: false, expectedPlanHash: pick((dry as { structuredContent?: unknown }).structuredContent, 'planHash') });
  };
  when(/^I apply the upsert (\{.*\})$/, async (json: string) => {
    const c = await authenticate();
    result = c ? await applyAfterDryRun(c, JSON.parse(fill(json)) as Record<string, unknown>) : undefined;
  });

  let pair: ToolResult[] = [];
  when(/^I apply these two upserts at once: (\{.*\}) \|\| (\{.*\})$/, async (first: string, second: string) => {
    const c = await authenticate();
    if (!c) return;
    const inputs = [first, second].map((json) => JSON.parse(fill(json)) as Record<string, unknown>);
    // Both are reviewed (dry run) against the same library before either is applied.
    const hashes = await Promise.all(inputs.map(async (input) => pick(((await ctx.mcp.callTool(c, 'library_upsert_assets', { ...input, dryRun: true })) as { structuredContent?: unknown }).structuredContent, 'planHash')));
    pair = await Promise.all(inputs.map((input, n) => ctx.mcp.callTool(c, 'library_upsert_assets', { ...input, dryRun: false, expectedPlanHash: hashes[n] })));
  });
  then(/^exactly one of the two upserts applied and the other is an error "(.*)"$/, (code: string) => {
    const applied = pair.filter((r) => r.isError !== true);
    const refused = pair.filter((r) => r.isError === true);
    expect({ applied: applied.length, refused: refused.length }).toEqual({ applied: 1, refused: 1 });
    expect(refused[0]).toMatchObject({ isError: true, code });
    remembered.set('winnerGloss', String(pick((applied[0] as { structuredContent?: unknown }).structuredContent, 'changed.0.after.gloss')));
    result = refused[0];
  });

  // ---- Applies at once, the gate and the import lock (spec 021 R19) ----
  given(/^the app is rebuilt with (\{.*\})$/, async (json: string) => {
    await ctx.dispose();
    ctx = createTestContext(JSON.parse(json) as TestContextOptions);
    await ctx.ready;
  });

  /** Every apply spends this long inside its transaction (so another one can be seen waiting for its turn). */
  given(/^every apply spends (\d+) ms inside its transaction$/, (ms: string) => {
    const unitOfWork = ctx.repositories.unitOfWork;
    const run = unitOfWork.run.bind(unitOfWork);
    unitOfWork.run = (fn, options) =>
      run(async (unit) => {
        await new Promise((done) => setTimeout(done, Number(ms)));
        return fn(unit);
      }, options);
  });

  let batch: { inputs: Record<string, unknown>[]; before: unknown[]; results: ToolResult[]; ms: number; readStatus: number | undefined } = {
    inputs: [],
    before: [],
    results: [],
    ms: 0,
    readStatus: undefined,
  };
  /** How many assets of the input's type its language has now (library_get_summary). */
  const countFor = async (c: ToolContext, input: Record<string, unknown>): Promise<unknown> =>
    pick(
      ((await ctx.mcp.callTool(c, 'library_get_summary', { language: input['language'] })) as { structuredContent?: unknown }).structuredContent,
      `counts.${String(input['type'])}.total`,
    );
  /** Each input is reviewed (dry run) first; then every apply is sent at once, with a REST read alongside when asked. */
  const applyAllAtOnce = async (inputs: Record<string, unknown>[], withRead: boolean): Promise<void> => {
    const c = await authenticate();
    if (!c) return;
    // What each language holds before: which apply wins the gate is up to timing, so the checks look at both.
    const before: unknown[] = [];
    for (const input of inputs) before.push(await countFor(c, input));
    const hashes: unknown[] = [];
    for (const input of inputs) hashes.push(pick(((await ctx.mcp.callTool(c, 'library_upsert_assets', { ...input, dryRun: true })) as { structuredContent?: unknown }).structuredContent, 'planHash'));
    const started = Date.now();
    const read = withRead ? as(ctx.server, 'admin').get('/api/languages').then((r) => r.status) : Promise.resolve(undefined);
    const results = await Promise.all(inputs.map((input, n) => ctx.mcp.callTool(c, 'library_upsert_assets', { ...input, dryRun: false, expectedPlanHash: hashes[n] })));
    batch = { inputs, before, results, ms: Date.now() - started, readStatus: await read };
  };
  when(/^I apply all of these upserts at once(, with a REST read alongside)?: (\[.*\])$/, (alongside: string | undefined, json: string) =>
    applyAllAtOnce(JSON.parse(fill(json)) as Record<string, unknown>[], alongside !== undefined),
  );
  then('every one of those upserts applied or was refused with a CONFLICT', () => {
    expect(batch.results.map((r) => (r.isError === true ? (r as { code?: string }).code : 'applied'))).toEqual(batch.results.map((r) => (r.isError === true ? 'CONFLICT' : 'applied')));
    expect(batch.results.filter((r) => r.isError !== true).length).toBeGreaterThan(0);
  });
  then(/^exactly one of those upserts applied and the other is a CONFLICT saying "(.*)"$/, (text: string) => {
    const refused = batch.results.filter((r) => r.isError === true);
    expect({ applied: batch.results.length - refused.length, refused: refused.length }).toEqual({ applied: 1, refused: 1 });
    expect(refused[0]).toMatchObject({ code: 'CONFLICT' });
    expect(JSON.stringify(refused[0])).toContain(text);
  });
  /**
   * Whichever apply won the gate (arrival order at the gate is not fixed: each call does its own reads first), the
   * winner's language gained exactly `n` assets and the refused one's language gained none.
   */
  then(/^the applied upsert added (\d+) "(.*)" to its language and the refused one added none$/, async (n: string, type: string) => {
    const c = await authenticate();
    if (!c) throw new Error('no token');
    const applied = batch.results.findIndex((r) => r.isError !== true);
    const refused = batch.results.findIndex((r) => r.isError === true);
    const at = (i: number): Record<string, unknown> => ({ ...batch.inputs[i], type });
    expect({ applied: await countFor(c, at(applied)), refused: await countFor(c, at(refused)) }).toEqual({
      applied: Number(batch.before[applied] ?? 0) + Number(n),
      refused: batch.before[refused],
    });
  });

  then('the REST read answered 200', () => {
    expect(batch.readStatus).toBe(200);
  });

  /**
   * Postgres only (CLT-163): how many of the app's own connections (`poolMax`) hold or wait for an import lock, sampled
   * from `pg_locks` every few ms through the shared test pool. Only an apply's transaction takes that lock (the
   * language's advisory lock, its first statement, kept until the transaction ends), and an apply in the gate has at most
   * one read on the pool beside it: at most N such transactions means at most 2 x N connections held by applies. The
   * app's other reads take no lock and are not counted (the tool reads the language before the gate and the assets
   * after it; `pg_stat_activity` alone cannot tell a parameterised read from a transaction).
   */
  let transactions: { stop: () => Promise<number> } | undefined;
  given("the app's import transactions are counted", () => {
    const sampler = { on: true, peak: 0 };
    const loop = (async (): Promise<number> => {
      while (sampler.on) {
        const sample = await testDatabase().db.execute<{ n: number }>(
          sql`select count(distinct l.pid)::int as n from pg_locks l join pg_stat_activity a on a.pid = l.pid where l.locktype = 'advisory' and a.application_name = ${OWN_POOL_APPLICATION_NAME}`,
        );
        sampler.peak = Math.max(sampler.peak, sample.rows[0]?.n ?? 0);
        await new Promise((done) => setTimeout(done, 2));
      }
      return sampler.peak;
    })();
    transactions = {
      stop: () => {
        sampler.on = false;
        return loop;
      },
    };
  });
  then(/^the app never had more than (\d+) import transactions? open at once$/, async (most: string) => {
    const peak = await transactions?.stop();
    // Above 0: the count saw the applies' transactions at all (the pool's name and the query are right).
    expect(peak).toBeGreaterThan(0);
    expect(peak).toBeLessThanOrEqual(Number(most));
  });
  then(/^those upserts finished within (\d+) ms$/, (ms: string) => {
    expect(batch.ms).toBeLessThan(Number(ms));
  });

  // Postgres only: the advisory lock another instance would hold, from a second connection.
  let releaseLock: (() => void) | undefined;
  let lockHolder: Promise<void> | undefined;
  given(/^another connection holds the import lock of "(.*)"$/, async (language: string) => {
    const db = testDatabase().db;
    let held!: () => void;
    const acquired = new Promise<void>((resolve) => (held = resolve));
    lockHolder = db.transaction(async (tx) => {
      await tx.execute(sql`select pg_advisory_xact_lock(hashtext(${`library-upsert:${language}`}))`);
      held();
      await new Promise<void>((resolve) => (releaseLock = resolve));
    });
    await acquired;
  });
  when('the other connection releases the import lock', async () => {
    releaseLock?.();
    await lockHolder;
  });

  // Postgres only: a REST edit started while the apply holds its row locks.
  let restEdit: Promise<number> | undefined;
  let editWaited = false;
  /** Right after `lockAndReplan`, as the apply starts writing: the edit starts, and the apply carries on once it is seen waiting. */
  given(/^a REST edit of "(.*)" with (.*) arrives while the upsert holds its locks$/, (url: string, json: string) => {
    const repo = ctx.repositories.phonics;
    const original = repo.updateWords.bind(repo);
    let started = false;
    repo.updateWords = async (updates, unit) => {
      if (updates.length > 0 && !started) {
        started = true;
        restEdit = as(ctx.server, 'admin').patch(fill(url)).send(JSON.parse(fill(json)) as object).then((r) => r.status);
        await eventually(async () => {
          const waiting = await testDatabase().db.execute<{ n: number }>(sql`select count(*)::int as n from pg_stat_activity where datname = current_database() and wait_event_type = 'Lock'`);
          expect(waiting.rows[0]?.n).toBeGreaterThan(0);
        });
        editWaited = true;
      }
      return original(updates, unit);
    };
  });
  then('the REST edit waited for the apply and then went through', async () => {
    expect(editWaited).toBe(true);
    expect(await restEdit).toBe(200);
  });

  /** A REST edit that lands after the tool's own hash check and right before its transaction opens (the window a stale plan used to be applied in). */
  given(/^an admin edits "(.*)" with (.*) when the upsert opens its transaction$/, (url: string, json: string) => {
    const unitOfWork = ctx.repositories.unitOfWork;
    const run = unitOfWork.run.bind(unitOfWork);
    let done = false;
    unitOfWork.run = async (fn, options) => {
      if (!done) {
        done = true;
        const response = await as(ctx.server, 'admin').patch(fill(url)).send(JSON.parse(fill(json)) as object);
        expect(response.status).toBeLessThan(300);
      }
      return run(fn, options);
    };
  });

  // Data set up (or compared against) through the REST API, as an admin: the tools must agree with it.
  given(/^an admin sends (POST|PATCH) "(.*)" with (.*)$/, async (method: string, url: string, json: string) => {
    const agent = as(ctx.server, 'admin');
    const call = (method === 'POST' ? agent.post : agent.patch)(fill(url));
    const response = await call.send(JSON.parse(fill(json)) as object);
    rest = { status: response.status, body: response.body as unknown };
    expect(response.status).toBeLessThan(300);
  });

  given(/^an admin uploads an MPEG audio file to "(.*)"$/, async (url: string) => {
    const bytes = Buffer.from([0x49, 0x44, 0x33, 0x04, 0, 0, 0, 0, 0, 0, 0, 0, ...Array.from({ length: 52 }, (_, i) => i)]);
    const response = await request(ctx.server).put(fill(url)).set(MOCK_USER_HEADER, MOCK_USERS.admin).attach('file', bytes, { filename: 'a.mp3', contentType: 'audio/mpeg' });
    expect(response.status).toBeLessThan(300);
  });

  given(/^I remember the REST response field "(.*)" as "(.*)"$/, (dotted: string, name: string) => {
    remembered.set(name, String(pick(rest?.body, dotted)));
  });

  given(/^I remember the result field "(.*)" as "(.*)"$/, (dotted: string, name: string) => {
    remembered.set(name, String(pick((result as { structuredContent?: unknown } | undefined)?.structuredContent, dotted)));
  });

  then(/^the result equals the REST response of GET "(.*)"$/, async (url: string) => {
    const response = await as(ctx.server, 'admin').get(fill(url));
    expect(response.status).toBe(200);
    expect((result as { structuredContent?: unknown } | undefined)?.structuredContent).toEqual(response.body);
  });

  // CLT-131: a text (not JSON) REST answer, read without credentials, against a result field.
  then('the result should name no email', () => {
    expect(JSON.stringify(result)).not.toContain('@');
  });

  then(/^the result "(.*)" is the text of GET "(.*)"$/, async (dotted: string, url: string) => {
    const response = await request(ctx.server).get(fill(url));
    expect(response.status).toBe(200);
    expect(pick((result as { structuredContent?: unknown } | undefined)?.structuredContent, dotted)).toBe(response.text);
  });

  then(/^the result "(.*)" matches the REST response of GET "(.*)"$/, async (dotted: string, url: string) => {
    const response = await as(ctx.server, 'admin').get(fill(url));
    expect(response.status).toBe(200);
    expect(pick((result as { structuredContent?: unknown } | undefined)?.structuredContent, dotted)).toEqual(response.body);
  });

  /** Git Issue #85 review: revisions_get_status adds a total and a truncated flag to each list it caps; REST has none. */
  then(/^the result "(.*)" without its caps matches the REST response of GET "(.*)"$/, async (dotted: string, url: string) => {
    const response = await as(ctx.server, 'admin').get(fill(url));
    expect(response.status).toBe(200);
    const CAP = /^(?:[a-z]+(?:Total|Truncated))$/;
    const uncapped = (value: unknown): unknown =>
      Array.isArray(value)
        ? value.map(uncapped)
        : value !== null && typeof value === 'object'
          ? Object.fromEntries(Object.entries(value).filter(([key]) => !CAP.test(key)).map(([key, inner]) => [key, uncapped(inner)]))
          : value;
    expect(uncapped(pick((result as { structuredContent?: unknown } | undefined)?.structuredContent, dotted))).toEqual(response.body);
  });

  /** Spec 086: requirements_list_missing keeps the REST check's rules that are not complete, each capped, and agrees on every count. */
  then(/^the gaps in the result agree with the REST check of GET "(.*)", capped at (\d+)$/, async (url: string, capText: string) => {
    const cap = Number(capText);
    const response = await as(ctx.server, 'admin').get(fill(url));
    expect(response.status).toBe(200);
    type Failure = { key: string; text: string; failed: unknown[] };
    type Rule = { key: string; assetType: string; status: string; short: number; failures: Failure[]; allMustPass: boolean; replaces: boolean; note: string | null };
    const check = response.body as { status: string; engineSlug: string; rules: Rule[] };
    const answer = (result as { structuredContent?: unknown } | undefined)?.structuredContent as {
      status: string;
      engineSlug: string;
      rules: { key: string; allMustPass: boolean; failing: Failure[]; failingTotal: number; failingTruncated: boolean }[];
      byType: { assetType: string; short: number; missingAudio: number; failingItems: number }[];
    };
    expect(answer.status).toBe(check.status);
    expect(answer.engineSlug).toBe(check.engineSlug);
    const gaps = check.rules.filter((rule) => rule.status !== 'complete');
    expect(answer.rules.map((rule) => rule.key)).toEqual(gaps.map((rule) => rule.key));
    answer.rules.forEach((rule, index) => {
      const gap = gaps[index];
      if (gap === undefined) throw new Error(`no REST rule for ${rule.key}`);
      const { failures, replaces: _replaces, ...counts } = gap;
      expect(rule).toMatchObject(counts);
      expect(rule.failingTotal).toBe(failures.length);
      expect(rule.failing).toEqual(failures.slice(0, cap).map(({ key, text, failed }) => ({ key, text, failed })));
      expect(rule.failingTruncated).toBe(failures.length > cap);
    });
    for (const type of answer.byType) {
      const ofType = gaps.filter((rule) => rule.assetType === type.assetType);
      const failing = ofType.flatMap((rule) => rule.failures);
      const audioless = failing.filter((item) => item.failed.some((failed) => (failed as { type: string }).type === 'audioRequired'));
      expect(type).toEqual({
        assetType: type.assetType,
        short: ofType.reduce((sum, rule) => sum + rule.short, 0),
        missingAudio: new Set(audioless.map((item) => item.key)).size,
        failingItems: new Set(failing.map((item) => item.key)).size,
      });
    }
    expect(answer.byType.map((type) => type.assetType).sort()).toEqual([...new Set(gaps.map((rule) => rule.assetType))].sort());
  });

  // ---- Publishing, for the inventory tools' live fields (CLT-159): the set-up the REST revisions scenarios use ----
  /** The newest version of a slot without a book, as the spec 029 builder picks it. */
  const newestPack = async (kind: 'engine' | 'lang', engine: string, lang?: string): Promise<ContentItemRecord> => {
    const versions = (await ctx.repositories.contentItems.findAll({ kind, engineSlug: engine, ...(lang === undefined ? {} : { langCode: lang }) })).filter(
      (item) => item.bookSlug === '',
    );
    const newest = pickLiveVersion(versions);
    if (!newest) throw new Error(`No ${kind} pack for ${engine}${lang === undefined ? '' : `/${lang}`}`);
    return newest;
  };

  given(/^an admin publishes the language "(.*)" with the app "(.*)"$/, async (lang: string, engine: string) => {
    const enginePack = await newestPack('engine', engine);
    const langPack = await newestPack('lang', engine, lang);
    // Packs extracted since spec 028 have their sizes; the language pack has its icon in the content store.
    await ctx.repositories.contentItems.insert({ ...enginePack, packBytes: 300, packFileCount: 3 });
    await ctx.repositories.contentItems.insert({ ...langPack, packBytes: 100, packFileCount: 2, iconBytes: 2, iconSha256: 'a'.repeat(64) });
    for (const key of [packManifestPath(enginePack.id), packManifestPath(langPack.id), iconPath(langPack.id)]) {
      await ctx.repositories.contentObjects.putBytes(key, Buffer.from('{}'), 'application/json');
    }
    const response = await as(ctx.server, 'admin').post('/api/revisions');
    expect(response.status).toBeLessThan(300);
  });

  given(/^an admin rolls back to revision (\d+)$/, async (number: string) => {
    const response = await as(ctx.server, 'admin').post(`/api/revisions/${number}/rollback`);
    expect(response.status).toBeLessThan(300);
  });

  // #121: a version uploaded later ships only once the language manifest pins it; an admin moves the pin over REST.
  given(/^the language manifest of "(.*)" pins the "(engine|core|lang)" version "(.*)" of "(.*)"$/, async (lang: string, kind: string, name: string, appKey: string) => {
    const manifest = await ctx.repositories.gameManifests.findLanguageManifest(lang);
    if (!manifest) throw new Error(`No language manifest of "${lang}"`);
    const response = await sendAsAdmin('PUT', `/api/game-manifests/${manifest.id}/entries/${appKey}/pins/${kind}`, `{"itemId":"{{${name}}}"}`);
    expect(response.status).toBe(200);
  });

  given(/^a new version of the "(.*)" language pack of "(.*)" is uploaded, remembered as "(.*)"$/, async (engine: string, lang: string, name: string) => {
    const newest = await newestPack('lang', engine, lang);
    const id = randomUUID();
    await ctx.repositories.contentItems.insert({ ...newest, id, version: newest.version + 1, storageKey: `zips/${id}.zip`, iconStorageKey: null, createdAt: new Date() });
    remembered.set(name, id);
  });

  /** REST parity for tools that add fields of their own (CLT-159's `newest`, `inLiveRevision`): those are left out first. */
  then(/^apart from "(.*)", the result(?: "(.*)")? matches the REST response of GET "(.*)"$/, async (fields: string, dotted: string | undefined, url: string) => {
    const response = await as(ctx.server, 'admin').get(fill(url));
    expect(response.status).toBe(200);
    const extra = new Set(fields.split(','));
    const strip = (value: unknown): unknown =>
      Array.isArray(value)
        ? value.map(strip)
        : value !== null && typeof value === 'object'
          ? Object.fromEntries(Object.entries(value).filter(([key]) => !extra.has(key)))
          : value;
    expect(strip(pick((result as { structuredContent?: unknown } | undefined)?.structuredContent, dotted ?? ''))).toEqual(response.body);
  });

  then(/^the version "(.*)" in the result "(.*)" has "(.*)" equal to (.*)$/, (id: string, dotted: string, field: string, json: string) => {
    const list = pick((result as { structuredContent?: unknown } | undefined)?.structuredContent, dotted);
    const found = Array.isArray(list) ? (list as Record<string, unknown>[]).find((item) => item['id'] === fill(id)) : undefined;
    expect(found).toBeDefined();
    expect(found?.[field]).toEqual(JSON.parse(fill(json)));
  });

  // ---- The rebuild a change schedules (CLT-159 FR-006, FR-011): the tools are built from the REST routes' deps ----
  const rebuildRequestId = async (): Promise<number> => {
    const response = await as(ctx.server, 'admin').get('/api/publishing');
    expect(response.status).toBe(200);
    return Number(pick(response.body, 'rebuild.requestId'));
  };
  let rebuildBefore = 0;
  given('the rebuild request id is read before the call', async () => {
    rebuildBefore = await rebuildRequestId();
  });
  then('the rebuild request id should have gone up by one', async () => {
    expect(await rebuildRequestId()).toBe(rebuildBefore + 1);
  });

  /** Notes at the length limit (CLT-159 FR-011): the text is made here, not written into the scenario. */
  when(/^notes of (\d+) characters are sent to "(.*)" for the version "(.*)"$/, async (count: string, name: string, id: string) => {
    const c = await authenticate();
    result = c ? await ctx.mcp.callTool(c, name, { id, versionNotes: 'n'.repeat(Number(count)) }) : undefined;
  });

  then(/^the result "(.*)" is an? (string|number|boolean|null)$/, (dotted: string, kind: string) => {
    const value = pick((result as { structuredContent?: unknown } | undefined)?.structuredContent, dotted);
    expect(value === null ? 'null' : typeof value).toBe(kind);
  });

  then(/^the result "(.*)" starts with "(.*)"$/, (dotted: string, prefix: string) => {
    const value = pick((result as { structuredContent?: unknown } | undefined)?.structuredContent, dotted);
    expect(String(value).startsWith(fill(prefix))).toBe(true);
  });

  then(/^the error details should include "(.*)"$/, (text: string) => {
    expect(JSON.stringify((result as { details?: unknown } | undefined)?.details)).toContain(fill(text));
  });

  then(/^the error message should include "(.*)"$/, (text: string) => {
    expect((result as { message?: string } | undefined)?.message).toContain(fill(text));
  });

  then(/^the error message should not include "(.*)"$/, (text: string) => {
    expect((result as { message?: string } | undefined)?.message).not.toContain(fill(text));
  });

  then('the token should authenticate to nothing', async () => {
    expect(await authenticate()).toBeNull();
  });

  // ---- Over every registered tool (spec 021, T027): the matrix is read from `registry.tools()`, never listed by hand. ----
  const registered = (): string[] => ctx.mcp.tools().map((tool) => tool.name).sort();
  /** What any token may call: the `read` and `upload` tools (CLT-159 added the first `upload` ones). */
  const registeredReadsAndUploads = (): string[] =>
    ctx.mcp.tools().filter((tool) => tool.requires === 'read' || tool.requires === 'upload').map((tool) => tool.name).sort();

  /** Git Issue #113: what an editor who is not an admin may call: every tool but the `admin` ones. */
  const registeredButAdmin = (): string[] => ctx.mcp.tools().filter((tool) => tool.requires !== 'admin').map((tool) => tool.name).sort();
  const LISTS: Record<string, () => string[]> = {
    'all the registered tools': registered,
    'all the registered tools but the admin tools': registeredButAdmin,
    'exactly the registered read and upload tools': registeredReadsAndUploads,
  };

  then(/^the listed tools are (all the registered tools|all the registered tools but the admin tools|exactly the registered read and upload tools)$/, (which: string) => {
    expect((listed ?? []).map((t) => t.name).sort()).toEqual(LISTS[which]?.());
  });

  then(/^every registered (edit|admin) tool is refused with FORBIDDEN$/, async (level: string) => {
    const c = await authenticate();
    expect(c).not.toBeNull();
    // At least one tool of the level exists, or the check would pass on nothing.
    expect(ctx.mcp.tools().some((t) => t.requires === level)).toBe(true);
    const refused: string[] = [];
    // `upload` tools are callable by every token; `edit` tools are refused to an upload token or a contributor, and
    // `admin` tools to everyone but an admin's edit token.
    for (const tool of ctx.mcp.tools().filter((t) => t.requires === level)) {
      const answer = c ? await ctx.mcp.callTool(c, tool.name, {}) : undefined;
      if (!(answer && answer.isError === true && answer.code === 'FORBIDDEN')) refused.push(tool.name);
    }
    expect(refused).toEqual([]);
  });

  let sampleResults: { tool: string; calls: number; ok: boolean; message?: string }[] = [];
  when('I call every registered write tool once with its sample input', async () => {
    const c = await authenticate();
    sampleResults = [];
    const values = new Map<string, string>();
    const fillInput = (value: unknown): unknown =>
      typeof value === 'string' && value.startsWith('$') ? (values.get(value.slice(1)) ?? value) : Array.isArray(value) ? value.map(fillInput) : value !== null && typeof value === 'object' ? Object.fromEntries(Object.entries(value).map(([k, v]) => [k, fillInput(v)])) : value;
    for (const sample of WRITE_SAMPLES) {
      if (!ctx.mcp.tools().some((tool) => tool.name === sample.tool)) continue;
      const input = fillInput(sample.input) as Record<string, unknown>;
      // An apply is reviewed first: the dry run's planHash goes with it (and the dry run is a logged call of the tool too).
      if (sample.dryRunFirst && c) {
        const dry = await ctx.mcp.callTool(c, sample.tool, { ...input, dryRun: true });
        input['expectedPlanHash'] = pick((dry as { structuredContent?: unknown }).structuredContent, 'planHash');
      }
      const answer = c ? await ctx.mcp.callTool(c, sample.tool, input) : undefined;
      const failed = !answer || answer.isError === true;
      sampleResults.push({ tool: sample.tool, calls: sample.dryRunFirst ? 2 : 1, ok: !failed, ...(failed && answer ? { message: JSON.stringify(answer) } : {}) });
      if (sample.remember && answer && answer.isError !== true) values.set(sample.remember.name, String(pick((answer as { structuredContent?: unknown }).structuredContent, sample.remember.field)));
    }
    tool = c;
  });
  then('every registered write tool has a sample input', () => {
    const writes = ctx.mcp.tools().filter((t) => t.requires !== 'read').map((t) => t.name);
    expect(writes.filter((name) => !WRITE_SAMPLES.some((s) => s.tool === name))).toEqual([]);
  });
  then('every call succeeded', () => {
    expect(sampleResults.filter((r) => !r.ok)).toEqual([]);
  });
  then('each write tool was logged once as "mcp tool write" with its name, the token id and its affected ids', () => {
    const lines = ctx.logs.map((l) => JSON.parse(l) as Record<string, unknown>).filter((l) => l['msg'] === 'mcp tool write');
    for (const { tool: name, calls } of sampleResults) {
      const forTool = lines.filter((l) => l['tool'] === name);
      expect({ tool: name, count: forTool.length }).toEqual({ tool: name, count: calls });
      const line = forTool[forTool.length - 1] ?? {};
      expect(line['tokenId']).toBe(tool?.tokenId);
      expect(line['ok']).toBe(true);
      const ids = (line['assetIds'] as unknown[] | undefined) ?? [];
      // Asset ids, or a named subject (`snapshotId`, `languageCode`, `engineSlug`, `appKey`, ...: a string, or a list of them).
      const subjects = Object.entries(line).filter(([key, value]) => key !== 'tokenId' && /(Id|Code|Slug|Key)$/.test(key) && (typeof value === 'string' || (Array.isArray(value) && value.length > 0)));
      expect({ tool: name, ids: ids.length > 0 || subjects.length > 0 }).toEqual({ tool: name, ids: true });
    }
  });
  then("each write tool that stores something left one change entry naming it and the token's owner, and the check-only tools none (Git Issue #118)", async () => {
    const rows = (await ctx.repositories.auditLog.findPage({ kind: 'change', limit: 200, offset: 0 })).rows;
    const counts = sampleResults.map(({ tool: name }) => ({ tool: name, entries: rows.filter((row) => row.operation === name).length }));
    // The samples of the tools that store only sometimes are dry runs (apps.write.mcp.feature checks a stored one).
    expect(counts).toEqual(sampleResults.map(({ tool: name }) => ({ tool: name, entries: name in NOT_RECORDED_TOOLS || name in RECORDED_WHEN_STORED_TOOLS ? 0 : 1 })));
    for (const row of rows) {
      expect(row).toMatchObject({ via: 'mcp', actorEmail: tool?.user.email, actorUserId: tool?.user.id, path: null, status: null });
      expect(row.records.length).toBeGreaterThan(0);
    }
  });
  then('no log line contains the token or an uploaded file', () => {
    const raw = headers?.replace('Bearer ', '') ?? '';
    for (const secret of [raw, ...SAMPLE_UPLOADS]) expect(ctx.logs.filter((l) => l.includes(secret))).toEqual([]);
  });

  then(/^the listed tool names should be "(.*)"$/, (names: string) => {
    expect((listed ?? []).map((t) => t.name).filter((n) => n.startsWith('probe_')).sort().join(',')).toBe(names);
  });

  then(/^the listed tools should include "(.*)"$/, (names: string) => {
    expect((listed ?? []).map((t) => t.name)).toEqual(expect.arrayContaining(names.split(',')));
  });

  then(/^the listed tools should not include "(.*)"$/, (names: string) => {
    expect((listed ?? []).map((t) => t.name)).not.toEqual(expect.arrayContaining(names.split(',')));
  });

  when('I start counting the phonics repository calls', () => {
    phonicsCalls = 0;
  });
  then(/^I remember the phonics repository call count as "(.*)"$/, (name: string) => {
    callCounts.set(name, phonicsCalls);
  });
  then(/^the phonics repository call counts "(.*)" and "(.*)" should be equal$/, (a: string, b: string) => {
    expect(callCounts.get(a)).toBeGreaterThan(0);
    expect(callCounts.get(a)).toBe(callCounts.get(b));
  });

  then(/^the listed tool "(.*)" should be annotated destructive$/, (name: string) => {
    expect((listed ?? []).find((t) => t.name === name)?.annotations.destructiveHint).toBe(true);
  });

  then(/^the listed tool "(.*)" should not be annotated read-only$/, (name: string) => {
    const found = (listed ?? []).find((t) => t.name === name);
    expect(found).toBeDefined();
    expect(found?.annotations.readOnlyHint).toBe(false);
  });

  then(/^the app should have logged (\d+) "(.*)" lines? touching "(.*)"$/, (count: string, message: string, id: string) => {
    const lines = ctx.logs.map((l) => JSON.parse(l) as { msg?: string; assetIds?: string[] }).filter((l) => l.msg === message && (l.assetIds ?? []).includes(fill(id)));
    expect(lines).toHaveLength(Number(count));
  });

  then(/^the app should have logged (\d+) "(.*)" lines? with the snapshot id "(.*)" and no asset ids$/, (count: string, message: string, id: string) => {
    const lines = ctx.logs.map((l) => JSON.parse(l) as { msg?: string; assetIds?: string[]; snapshotId?: string }).filter((l) => l.msg === message && l.snapshotId === fill(id));
    expect(lines).toHaveLength(Number(count));
    expect(lines.every((l) => (l.assetIds ?? []).length === 0)).toBe(true);
  });

  /** Write lines of `tool` whose named subject `field` is `value` (or holds it, when several were recorded). */
  then(/^the app should have logged (\d+) "mcp tool write" lines? for "(.*)" with "(.*)" equal to "(.*)" and ok (true|false)$/, (count: string, name: string, field: string, value: string, ok: string) => {
    const lines = ctx.logs
      .map((l) => JSON.parse(l) as Record<string, unknown>)
      .filter((l) => l['msg'] === 'mcp tool write' && l['tool'] === name && l['ok'] === (ok === 'true'))
      .filter((l) => l[field] === fill(value) || (Array.isArray(l[field]) && (l[field] as unknown[]).includes(fill(value))));
    expect(lines).toHaveLength(Number(count));
    for (const line of lines) expect(line['tokenId']).toBe(tool?.tokenId);
  });

  then(/^no log line should contain "(.*)"$/, (text: string) => {
    expect(ctx.logs.filter((l) => l.includes(text))).toEqual([]);
  });

  const listedTool = (name: string): ListedTool => {
    const found = (listed ?? []).find((t) => t.name === name);
    if (!found) throw new Error(`${name} is not listed`);
    return found;
  };
  /** A property of a listed JSON Schema by dotted path; array levels are stepped through (`languages.status`). */
  const schemaField = (schema: unknown, dotted: string): Record<string, unknown> | undefined =>
    dotted.split('.').reduce<Record<string, unknown> | undefined>((node, key) => {
      const items = node?.['type'] === 'array' ? (node['items'] as Record<string, unknown> | undefined) : node;
      return (items?.['properties'] as Record<string, Record<string, unknown>> | undefined)?.[key];
    }, schema as Record<string, unknown>);

  then(/^the listed tool "(.*)" output field "(.*)" should be described with "(.*)"$/, (name: string, dotted: string, text: string) => {
    expect(String(schemaField(listedTool(name).outputSchema, dotted)?.['description'])).toContain(text);
  });
  then(/^the listed tool "(.*)" input field "(.*)" should be described with "(.*)"$/, (name: string, dotted: string, text: string) => {
    expect(String(schemaField(listedTool(name).inputSchema, dotted)?.['description'])).toContain(text);
  });
  then(/^the listed tool "(.*)" output schema should not mention "(.*)"$/, (name: string, text: string) => {
    expect(JSON.stringify(listedTool(name).outputSchema)).not.toContain(text);
  });
  then(/^the listed tool "(.*)" input field "(.*)" should be the enum "(.*)"$/, (name: string, dotted: string, values: string) => {
    expect(schemaField(listedTool(name).inputSchema, dotted)?.['enum']).toEqual(values.split(','));
  });
  then(/^the listed tool "(.*)" should not be annotated destructive$/, (name: string) => {
    expect(listedTool(name).annotations.destructiveHint).toBe(false);
  });
  then(/^the listed tool "(.*)" should be annotated idempotent$/, (name: string) => {
    expect(listedTool(name).annotations.idempotentHint).toBe(true);
  });
  then(/^the result equals (\{.*\})$/, (json: string) => {
    expect((result as { structuredContent?: unknown } | undefined)?.structuredContent).toEqual(JSON.parse(fill(json)));
  });

  then(/^the listed tool "(.*)" should be annotated read-only$/, (name: string) => {
    expect((listed ?? []).find((t) => t.name === name)?.annotations.readOnlyHint).toBe(true);
  });

  then(/^the result is an error "(.*)"$/, (code: string) => {
    expect(result).toMatchObject({ isError: true, code });
  });

  then(/^the audit log's change "([^"]*)" should name "([^"]*)" and the user "(.*)"$/, async (operation: string, id: string, email: string) => {
    const rows = (await ctx.repositories.auditLog.findPage({ kind: 'change', limit: 200, offset: 0 })).rows.filter((row) => row.operation === operation);
    expect(rows.map((row) => row.records)).toEqual([[id, (await ctx.repositories.users.findByEmail(email))?.id]]);
  });

  // Git Issue #118: the `change` entries of one tool; records may name remembered ids.
  then(/^the audit log should hold (no|one) change "([^"]*)"(?: whose records include (.*))?$/, async (count: string, operation: string, ids: string | undefined) => {
    const rows = (await ctx.repositories.auditLog.findPage({ kind: 'change', limit: 200, offset: 0 })).rows.filter((row) => row.operation === operation);
    expect(rows).toHaveLength(count === 'no' ? 0 : 1);
    if (ids !== undefined) {
      const expected = [...ids.matchAll(/"([^"]*)"/g)].map((match) => fill(match[1] ?? ''));
      expect(rows[0]?.records).toEqual(expect.arrayContaining(expected));
    }
  });

  then('the result is not an error', () => {
    expect(result).toBeDefined();
    expect(result?.isError).not.toBe(true);
  });

  then(/^the result "(.*)" equals (.*)$/, (dotted: string, json: string) => {
    expect(pick((result as { structuredContent?: unknown } | undefined)?.structuredContent, dotted)).toEqual(JSON.parse(fill(json)));
  });

  then(/^the result "(.*)" does not equal (.*)$/, (dotted: string, json: string) => {
    expect(pick((result as { structuredContent?: unknown } | undefined)?.structuredContent, dotted)).not.toEqual(JSON.parse(fill(json)));
  });

  then(/^the result "(.*)" contains "(.*)"$/, (dotted: string, text: string) => {
    expect(String(pick((result as { structuredContent?: unknown } | undefined)?.structuredContent, dotted))).toContain(fill(text));
  });

  when(/^I call the upsert tool with (\d+) generated "(.*)" items in "(.*)"$/, async (count: string, type: string, language: string) => {
    const c = await authenticate();
    const items = Array.from({ length: Number(count) }, (_v, i) => ({ text: `g${String(i)}` }));
    result = c ? await ctx.mcp.callTool(c, 'library_upsert_assets', { language, type, items }) : undefined;
  });

  then(/^the listed tool "(.*)" description should include "(.*)"$/, (name: string, text: string) => {
    expect((listed ?? []).find((t) => t.name === name)?.description).toContain(text);
  });

  /** Makes the registry fail, after its real write, on the n-th registration (what a crash in the middle of an apply looks like). */
  given(/^the registry fails after registering (\d+) rows$/, (n: string) => {
    const writer = ctx.repositories.registryWriter;
    const original = writer.register.bind(writer);
    let calls = 0;
    writer.register = async (unit, entry) => {
      await original(unit, entry);
      calls += 1;
      if (calls === Number(n)) throw new Error('the registry failed on purpose');
    };
  });

  /**
   * Makes the library upsert fail right after a named workflow step, from the outside: the repository or unit-of-work
   * call that step ends with does its real work, then throws.
   */
  given(/^the upsert fails after the step "(.*)"$/, (step: string) => {
    const boom = (): never => {
      throw new Error(`failed on purpose after ${step}`);
    };
    const afterReal = (name: 'insertWords' | 'insertWordSegments'): void => {
      const repo = ctx.repositories.phonics;
      const original = (repo[name] as (...a: never[]) => Promise<void>).bind(repo);
      (repo as unknown as Record<string, unknown>)[name] = async (...args: never[]): Promise<void> => {
        await original(...args);
        boom();
      };
    };
    /** Counts only what runs inside the apply's unit of work (the dry run before it reads too). */
    let inUnit = false;
    const trackUnit = (): void => {
      const unitOfWork = ctx.repositories.unitOfWork;
      const run = unitOfWork.run.bind(unitOfWork);
      unitOfWork.run = async (fn, options) => {
        inUnit = true;
        try {
          return await run(fn, options);
        } finally {
          inUnit = false;
        }
      };
    };
    if (step === 'lockAndReplan') {
      // The replan's last read is the registry listing (the planner's final read); the 2nd one inside the unit is the replan's.
      trackUnit();
      const library = ctx.repositories.library;
      const original = library.listAssets.bind(library);
      let calls = 0;
      library.listAssets = async (...args) => {
        const rows = await original(...args);
        if (inUnit) {
          calls += 1;
          if (calls === 2) boom();
        }
        return rows;
      };
    } else if (step === 'resolveReferences') {
      // Inside the unit the planner reads the graphemes twice per plan (references, sound ids), once for the pre-lock plan and once
      // for the replan under the locks (4 reads); step 1 reads them again, and that 5th read fails.
      trackUnit();
      const repo = ctx.repositories.phonics;
      const original = repo.listGraphemes.bind(repo);
      let calls = 0;
      repo.listGraphemes = (...args) => {
        if (inUnit) calls += 1;
        return inUnit && calls === 5 ? Promise.reject(new Error('failed on purpose after resolveReferences')) : original(...args);
      };
    } else if (step === 'writeAssets') afterReal('insertWords');
    else if (step === 'writeSoundsAndSegments') afterReal('insertWordSegments');
    else if (step === 'writeRegistryEntries') {
      // The last registry write of the apply does its real work, then fails: the 2nd registration, or the touch.
      const writer = ctx.repositories.registryWriter;
      const register = writer.register.bind(writer);
      const touch = writer.touch.bind(writer);
      let registered = 0;
      writer.register = async (unit, entry) => {
        await register(unit, entry);
        registered += 1;
        if (registered === 2) boom();
      };
      writer.touch = async (unit, id, change) => {
        await touch(unit, id, change);
        boom();
      };
    } else if (step === 'collectTouched') {
      const unitOfWork = ctx.repositories.unitOfWork;
      const run = unitOfWork.run.bind(unitOfWork);
      unitOfWork.run = (fn, options) => run(async (unit) => {
        await fn(unit);
        return boom();
      }, options);
    } else throw new Error(`Unknown step ${step}`);
  });

  then(/^the registry has no (syllable|word) rows in "(.*)"$/, async (type: string, language: string) => {
    expect((await ctx.repositories.library.listAssets(language)).filter((row) => row.assetType === type)).toEqual([]);
  });

  then(/^the result "(.*)" has (\d+) items?$/, (dotted: string, count: string) => {
    const value = pick((result as { structuredContent?: unknown } | undefined)?.structuredContent, dotted);
    expect(Array.isArray(value) ? value.length : -1).toBe(Number(count));
  });

  then(/^the result "(.*)" has at most (\d+) items?, and "(.*)" says whether more exist$/, (dotted: string, count: string, flag: string) => {
    const content = (result as { structuredContent?: unknown } | undefined)?.structuredContent;
    const value = pick(content, dotted);
    const total = pick(content, `${dotted}Total`);
    expect(Array.isArray(value) && value.length <= Number(count)).toBe(true);
    expect(pick(content, flag)).toBe(typeof total === 'number' && total > Number(count));
  });

  // ---- Gameplay data documents (CLT-158): parts read by JSON pointer, compared with the REST document ----
  const structured = (): unknown => (result as { structuredContent?: unknown } | undefined)?.structuredContent;
  /** The document (`data`) of a REST content detail. */
  const restDocument = async (url: string): Promise<unknown> => {
    const response = await as(ctx.server, 'admin').get(fill(url));
    expect(response.status).toBe(200);
    return (response.body as { data: unknown }).data;
  };
  const jsonSize = (value: unknown): number => Buffer.byteLength(JSON.stringify(value), 'utf8');

  then(/^the result has no "(.*)"$/, (field: string) => {
    expect(structured()).not.toHaveProperty(field);
  });

  then(/^the slice "(.*)" of the REST document of GET "(.*)" equals the result "(.*)"$/, async (pointer: string, url: string, dotted: string) => {
    expect(pick(structured(), dotted)).toEqual(getAt(await restDocument(url), pointer));
  });

  then(/^the size of the slice "(.*)" of the REST document of GET "(.*)" is the result "(.*)"$/, async (pointer: string, url: string, dotted: string) => {
    expect(pick(structured(), dotted)).toBe(jsonSize(getAt(await restDocument(url), pointer)));
  });

  then(/^the outline lists every child of "(.*)" in the REST document of GET "(.*)", in order, with its size$/, async (pointer: string, url: string) => {
    const value = getAt(await restDocument(url), pointer);
    const children: [string | number, unknown][] = Array.isArray(value) ? value.map((child, index) => [index, child]) : Object.entries(value as Record<string, unknown>);
    const outline = pick(structured(), 'outline') as { path: string; key: string; bytes: number }[];
    expect(outline.map(({ path, key, bytes }) => ({ path, key, bytes }))).toEqual(
      children.map(([key, child]) => ({ path: childPointer(pointer, key), key: String(key), bytes: jsonSize(child) })),
    );
  });

  /** The REST document's JSON text, so `{{name}}` puts the whole document into a tool call. */
  given(/^I remember the REST document of GET "([^"]*)"(?: with "([^"]*)" set to (.*))? as "([^"]*)"$/, async (url: string, pointer: string | undefined, json: string | undefined, name: string) => {
    const document = await restDocument(url);
    remembered.set(name, JSON.stringify(pointer === undefined ? document : replaceAt(document, pointer, JSON.parse(json ?? 'null'))));
  });

  /** A second FTM schema version (only the root title differs, so every FTM document still passes it); not activated. */
  given(/^an admin saves FTM's schema with a new title at "(.*)" as revision (\d+)$/, async (version: string, revision: string) => {
    const definition = ftmDefinitionFixture();
    definition.schemaVersion = version;
    definition.root.title = 'Feed The Monster content (retitled)';
    const response = await as(ctx.server, 'admin')
      .post(`/api/apps/${FTM_APP_ID}/schema/versions`)
      .send({ definition, baseRevision: Number(revision) - 1 });
    expect(response.status).toBe(201);
    expect((response.body as { revision: number; active: boolean })).toMatchObject({ revision: Number(revision), active: false });
  });

  then(/^the REST document of GET "(.*)" equals the remembered "([^"]*)"(?: with "([^"]*)" set to (.*))?$/, async (url: string, name: string, pointer: string | undefined, json: string | undefined) => {
    const before = JSON.parse(remembered.get(name) ?? 'null') as unknown;
    const expected = pointer === undefined ? before : replaceAt(before, pointer, JSON.parse(fill(json ?? 'null')));
    expect(await restDocument(url)).toEqual(expected);
  });

  then(/^the REST response of GET "(.*)" has (\d+) items?$/, async (url: string, count: string) => {
    const response = await as(ctx.server, 'admin').get(fill(url));
    expect(response.status).toBe(200);
    expect((response.body as unknown[]).length).toBe(Number(count));
  });

  /** REST parity for a result that leaves a REST field out (`data`) and adds its own (`bytes`). */
  then(/^the REST response of GET "(.*)" without "(.*)" matches the result apart from "(.*)"$/, async (url: string, left: string, extra: string) => {
    const response = await as(ctx.server, 'admin').get(fill(url));
    expect(response.status).toBe(200);
    const without = (value: unknown, keys: string[]): Record<string, unknown> =>
      Object.fromEntries(Object.entries(value as Record<string, unknown>).filter(([key]) => !keys.includes(key)));
    expect(without(structured(), extra.split(','))).toEqual(without(response.body, left.split(',')));
  });

  then(/^the REST status of GET "(.*)" is (\d+)$/, async (url: string, status: string) => {
    expect((await as(ctx.server, 'admin').get(fill(url))).status).toBe(Number(status));
  });

  then(/^the REST status of POST "(.*)" with (.*) is (\d+)$/, async (url: string, json: string, status: string) => {
    expect((await as(ctx.server, 'admin').post(fill(url)).send(JSON.parse(fill(json)) as object)).status).toBe(Number(status));
  });

  /** The tool's refusal carries REST's message (before its next step) and REST's details (PIN P11). */
  then(/^the REST answer to (POST|PATCH) "(.*)" with (.*) is a (\d+) with the error's message and details$/, async (method: string, url: string, json: string, status: string) => {
    const agent = as(ctx.server, 'admin');
    const response = await (method === 'POST' ? agent.post : agent.patch)(fill(url)).send(JSON.parse(fill(json)) as object);
    expect(response.status).toBe(Number(status));
    const restError = (response.body as { error: { message: string; details?: unknown } }).error;
    const refusal = result as { message?: string; details?: unknown } | undefined;
    expect(refusal?.message?.startsWith(restError.message.trim().replace(/[.\s]+$/, ''))).toBe(true);
    expect(refusal?.details).toEqual(restError.details);
  });

  // ---- The language app tools (spec 039, CLT-236): REST's PUT and DELETE twins, and the stored language manifest ----
  const sendAsAdmin = (method: string, url: string, json: string): Test => {
    const agent = request(ctx.server);
    return (method === 'PUT' ? agent.put(fill(url)) : agent.delete(fill(url))).set(MOCK_USER_HEADER, MOCK_USERS.admin).send(JSON.parse(fill(json)) as object);
  };

  given(/^an admin sends (PUT|DELETE) "(.*)" with (.*)$/, async (method: string, url: string, json: string) => {
    const response = await sendAsAdmin(method, url, json);
    rest = { status: response.status, body: response.body as unknown };
    expect(response.status).toBeLessThan(300);
  });

  /** A service refusal: the tool's message starts with REST's, and the details are REST's. */
  then(/^the REST answer to (PUT|DELETE) "(.*)" with (.*) is a (\d+) with the error's message and details$/, async (method: string, url: string, json: string, status: string) => {
    const response = await sendAsAdmin(method, url, json);
    expect(response.status).toBe(Number(status));
    const restError = (response.body as { error: { message: string; details?: unknown } }).error;
    const refusal = result as { message?: string; details?: unknown } | undefined;
    expect(refusal?.message?.startsWith(restError.message.trim().replace(/[.\s]+$/, ''))).toBe(true);
    expect(refusal?.details).toEqual(restError.details);
  });

  /** An input refusal: the tool's Zod issues carry the messages REST's 400 carries for the same body. */
  then(/^the error's issue messages are those of the REST answer to (PUT|DELETE) "(.*)" with (.*)$/, async (method: string, url: string, json: string) => {
    const response = await sendAsAdmin(method, url, json);
    expect(response.status).toBe(400);
    const messages = (issues: unknown): string[] => ((issues ?? []) as { message: string }[]).map((issue) => issue.message).sort();
    const restMessages = messages((response.body as { error: { details?: unknown } }).error.details);
    expect(restMessages.length).toBeGreaterThan(0);
    expect(messages((result as { details?: unknown } | undefined)?.details)).toEqual(restMessages);
  });

  // The mock's override rows are mock-only (`db:seed` loads none), so a scenario that relies on them stores them first,
  // as the REST scenarios do: they then run the same on Postgres (`npm run test:db`).
  given('the language app overrides of the mock data are stored', async () => {
    await ctx.ready;
    const rows = languageAppOverridesFixtures();
    for (const row of rows) await ctx.repositories.languageAppOverrides.put(row);
    // #121: the language manifests are made from the app lists at the start; made again from the stored choices, as
    // the change-over makes them on a database that holds these rows.
    for (const code of new Set(rows.map((row) => row.langCode))) await ctx.repositories.gameManifests.deleteByLanguage(code);
    await ctx.restart();
  });

  // #124: a tool's change writes the language manifest and nothing else.
  then(/^the stored language manifest of "(.*)" lists "(.*)", by "(.*)"$/, async (code: string, games: string, by: string) => {
    expect(await storedLanguageManifest(ctx.repositories.gameManifests, code)).toEqual({ games: games.split(', '), by });
  });

  // #121 Story 8, scenario 5: a token's change publishes nothing (no revision, no v2 file).
  then('nothing should have been published', async () => {
    expect(await ctx.repositories.revisions.findByNumber(1)).toBeUndefined();
    expect(await ctx.repositories.contentObjects.exists('static/v2/index.json')).toBe(false);
  });

  // ---- The admin tools (Git Issue #113) ----
  /** FTM's schema definition as JSON text, so `{{name}}` puts it into a tool call. */
  given(/^I remember FTM's schema definition as "(.*)"$/, (name: string) => {
    remembered.set(name, JSON.stringify(ftmDefinitionFixture()));
  });

  /** FTM's definition with another root title and schema version: a change every FTM document still passes. */
  given(/^I remember FTM's schema definition with the title "(.*)" at "(.*)" as "(.*)"$/, (title: string, version: string, name: string) => {
    const definition = ftmDefinitionFixture();
    definition.schemaVersion = version;
    definition.root.title = title;
    remembered.set(name, JSON.stringify(definition));
  });

  /** A definition the schema check refuses (a duplicate field key) but REST's body schema takes. */
  given(/^I remember FTM's schema definition with its first root field twice as "(.*)"$/, (name: string) => {
    const definition = ftmDefinitionFixture() as unknown as { root: { fields: unknown[] } };
    definition.root.fields.push(definition.root.fields[0]);
    remembered.set(name, JSON.stringify(definition));
  });

  given(/^I remember FTM's JSON Schema as "(.*)"$/, (name: string) => {
    remembered.set(name, JSON.stringify(ftmSchemaFixture()));
  });

  given(/^"(.*)" serves FTM's JSON Schema$/, (url: string) => {
    ctx.schemas.serve(url, ftmSchemaFixture());
  });

  /** A JSON Schema object whose compact JSON is about `bytes` long (one long description). */
  given(/^I remember a JSON Schema of (\d+) bytes as "(.*)"$/, (bytes: string, name: string) => {
    remembered.set(name, JSON.stringify({ type: 'object', description: 'x'.repeat(Number(bytes)) }));
  });

  then(/^the REST response of GET "(.*)" has "(.*)" equal to (.*)$/, async (url: string, dotted: string, json: string) => {
    const response = await as(ctx.server, 'admin').get(fill(url));
    expect(response.status).toBe(200);
    expect(pick(response.body, dotted)).toEqual(JSON.parse(fill(json)));
  });

  /** REST with the scenario's own bearer token (not the admin test identity): what REST answers that token. */
  then(/^the same token is answered (\d+) by REST (POST|PATCH|DELETE) "(.*)" with (.*)$/, async (status: string, method: string, url: string, json: string) => {
    const agent = request(ctx.server);
    const call = method === 'POST' ? agent.post(fill(url)) : method === 'PATCH' ? agent.patch(fill(url)) : agent.delete(fill(url));
    const response = await call.set('Authorization', headers ?? '').send(JSON.parse(fill(json)) as object);
    expect(response.status).toBe(Number(status));
  });

  /** REST parity for a tool that stores nothing (a check, an import, a dry run): the same body to REST, as an admin. */
  then(/^the result equals the REST response of POST "(.*)" with (.*)$/, async (url: string, json: string) => {
    const response = await as(ctx.server, 'admin').post(fill(url)).send(JSON.parse(fill(json)) as object);
    expect(response.status).toBe(200);
    expect(structured()).toEqual(response.body);
  });

  /** What the game reads: the public, credential-free document. */
  then(/^the public document of GET "(.*)" has (.*) at "(.*)"$/, async (url: string, json: string, pointer: string) => {
    const response = await request(ctx.server).get(fill(url));
    expect(response.status).toBe(200);
    expect(getAt(response.body, pointer)).toEqual(JSON.parse(json));
  });
};

export function bindMcpFeature(dir: string, file: string): void {
  autoBindSteps([loadFeature(featurePath(dir, file))], [mcpSteps]);
}
