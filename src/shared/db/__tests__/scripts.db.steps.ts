import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { sql } from 'drizzle-orm';
import { autoBindSteps, loadFeature, type StepDefinitions } from 'jest-cucumber';
import { createScratchDatabase, tableNames, TEST_CONNECT_TIMEOUT_MS, type ScratchDatabase } from '@test/support/database';
import { featurePath } from '@test/support/test-app';
import { describeFailure, runDbCommand } from '../cli';
import { createDatabase, type DatabaseHandle } from '../client';
import { deploymentOf, markDeployment } from '../deployment';
import { exitCodeOf } from '../exit-codes';
import { MIGRATIONS_FOLDER } from '../migrate';

const journalEntries = (): number =>
  (JSON.parse(readFileSync(path.resolve(MIGRATIONS_FOLDER, 'meta/_journal.json'), 'utf8')) as { entries: unknown[] })
    .entries.length;

/** How long the after-scenario clean-up (closing the pool, dropping the scratch database) may take. */
const DROP_TIMEOUT_MS = 120_000;

/** A local URL on a port where nothing listens (spec 016 T020). */
const NOBODY_LISTENS = 'postgres://cms:cms@127.0.0.1:1/cms';

const steps: StepDefinitions = ({ given, when, then, and }) => {
  let scratch: ScratchDatabase | undefined;
  let inspect: DatabaseHandle | undefined;
  let report: string | undefined;
  let failure: string | undefined;
  let remembered = '';
  let objectsDir: string | undefined;

  afterEach(async () => {
    if (objectsDir) rmSync(objectsDir, { recursive: true, force: true });
    objectsDir = undefined;
    await inspect?.close();
    await scratch?.drop();
    inspect = undefined;
    scratch = undefined;
    // Dropping a database (WITH (FORCE)) can take several seconds on a busy local server; Jest's 5 s default for
    // hooks made this suite fail intermittently.
  }, DROP_TIMEOUT_MS);

  const db = () => {
    if (!inspect) throw new Error('No database');
    return inspect.db;
  };

  let thrown: unknown;

  const run = async (command: string, source: NodeJS.ProcessEnv, args: readonly string[] = []): Promise<void> => {
    report = undefined;
    failure = undefined;
    thrown = undefined;
    try {
      report = await runDbCommand(command, { source, args });
    } catch (error: unknown) {
      thrown = error;
      failure = error instanceof Error ? error.message : String(error);
    }
  };

  const runHere = async (command: string): Promise<void> => {
    await run(command, { DATABASE_URL: scratch?.url });
    expect(failure).toBeUndefined();
  };

  /** Every row of every table, in a stable order: equal dumps mean equal databases. */
  const dump = async (): Promise<string> => {
    const parts: string[] = [];
    for (const name of tableNames()) {
      const result = await db().execute<{ row: string }>(
        sql`select to_jsonb(t)::text as row from ${sql.identifier(name)} t order by 1`,
      );
      parts.push(`${name}: ${result.rows.map((r) => r.row).join('\n')}`);
    }
    return parts.join('\n\n');
  };

  given('an empty local database', async () => {
    // A second "empty local database" in one scenario replaces the first: drop it, never leak it (spec 016 T013).
    await inspect?.close();
    await scratch?.drop();
    scratch = await createScratchDatabase();
    inspect = createDatabase({ url: scratch.url, poolMax: 2, idleMs: 1_000, connectTimeoutMs: TEST_CONNECT_TIMEOUT_MS });
    remembered = '';
  });

  /** The scratch database as an SSH tunnel would show it: 127.0.0.1 instead of localhost. */
  const tunnelShaped = (): string => {
    const url = new URL(scratch?.url ?? '');
    url.hostname = '127.0.0.1';
    return url.toString();
  };

  when(/^I run "([^"]*)" with CMS_DEPLOYMENT "(.*)"$/, async (command: string, deployment: string) => {
    await run(command, { DATABASE_URL: scratch?.url, CMS_DEPLOYMENT: deployment });
    expect(failure).toBeUndefined();
  });

  then(/^the database should be marked as the deployment "(.*)"$/, async (name: string) => {
    expect(await deploymentOf(db())).toBe(name);
  });

  and(/^the database is marked as the deployment "(.*)"$/, async (name: string) => {
    await markDeployment(db(), name);
  });

  let markFailures: string[] = [];

  when(/^(\d+) clients mark the database as the deployment "(.*)" at the same time$/, async (count: string, name: string) => {
    // One pool each, like the migrate container and the API: separate sessions racing on the same DDL.
    const clients = Array.from({ length: Number(count) }, () =>
      createDatabase({ url: scratch?.url ?? '', poolMax: 1, idleMs: 1_000, connectTimeoutMs: TEST_CONNECT_TIMEOUT_MS }),
    );
    try {
      await Promise.all(clients.map((client) => client.ping()));
      const results = await Promise.allSettled(clients.map((client) => markDeployment(client.db, name)));
      markFailures = results.flatMap((result) =>
        result.status === 'rejected' ? [result.reason instanceof Error ? `${result.reason.message} ${String(result.reason.cause)}` : String(result.reason)] : [],
      );
    } finally {
      await Promise.all(clients.map((client) => client.close()));
    }
  });

  then('every mark should have succeeded', () => {
    expect(markFailures).toEqual([]);
  });

  and(/^the marker table should hold (\d+) rows?$/, async (count: string) => {
    const result = await db().execute<{ n: number }>(sql`select count(*)::int as n from cms_deployment.marker`);
    expect(result.rows[0]?.n).toBe(Number(count));
  });

  when(/^I run "([^"]*)" through a tunnel-shaped URL to it$/, async (command: string) => {
    await run(command, { DATABASE_URL: tunnelShaped() });
  });

  when(
    /^I run "([^"]*)" with the arguments "(.*?)"( through a tunnel-shaped URL to it)?$/,
    async (command: string, line: string, tunnel: string | undefined) => {
      const url = tunnel ? tunnelShaped() : scratch?.url;
      await run(command, { DATABASE_URL: url }, line.split(' ').filter((word) => word !== ''));
    },
  );

  when(/^I run "([^"]*)" with the arguments "(.*?)" where nothing listens$/, async (command: string, line: string) => {
    await run(command, { DATABASE_URL: NOBODY_LISTENS }, line.split(' ').filter((word) => word !== ''));
  });

  then(/^it should fail with exit code (\d+) and the hint "(.*)"$/, (code: string, text: string) => {
    const described = describeFailure('rollback', thrown, { DATABASE_URL: NOBODY_LISTENS });
    expect(described.exitCode).toBe(Number(code));
    expect(described.line).toContain(text);
  });

  and(/^the database is marked as "(.*)"$/, async (name: string) => {
    if (name !== '') await markDeployment(db(), name);
  });

  then(/^it should fail with exit code (\d+) and "(.*)"$/, (code: string, text: string) => {
    expect(exitCodeOf(thrown)).toBe(Number(code));
    expect(failure).toContain(text);
  });

  then('it should not have failed', () => {
    expect(failure).toBeUndefined();
  });

  when(/^I run "([^"]*)"$/, async (command: string) => {
    if (command === 'migrate' || command === 'seed' || command === 'reset') await runHere(command);
    else await run(command, { DATABASE_URL: scratch?.url });
  });

  given('the database is migrated and seeded', async () => {
    await runHere('migrate');
    await runHere('seed');
  });

  then('every table should hold its fixtures', async () => {
    const counts: Record<string, number> = {};
    for (const name of tableNames()) {
      const result = await db().execute<{ n: number }>(sql`select count(*)::int as n from ${sql.identifier(name)}`);
      counts[name] = result.rows[0]?.n ?? -1;
    }
    expect(counts).toEqual({
      engines: 2,
      cores: 2,
      engine_slugs: 3,
      core_slugs: 2,
      languages: 5,
      language_app_overrides: 0,
      users: 3,
      mcp_tokens: 2,
      mcp_oauth_clients: 0,
      mcp_oauth_codes: 0,
      mcp_oauth_grants: 0,
      engine_requirement_versions: 0,
      requirement_activations: 0,
      revisions: 0,
      manifests: 4,
      game_manifests: 0,
      game_manifest_entries: 0,
      game_manifest_steps: 0,
      review_assignments: 0,
      review_assignment_checks: 0,
      groups: 0,
      group_manifests: 0,
      audit_entries: 0,
      content_items: 13,
      content_item_versions: 0,
      upload_claims: 0,
      pending_pack_deletions: 0,
      publishing_state: 1,
      sessions: 0,
      previews: 0,
      graphemes: 26,
      phonemes: 26,
      grapheme_sounds: 26,
      words: 0,
      word_segments: 0,
      apps: 1,
      app_contents: 1,
      app_schema_versions: 1,
      app_schema_activations: 1,
      app_content_versions: 1,
      app_content_references: 0,
      app_content_drafts: 0,
      app_schema_proposals: 0,
      library_assets: 52,
      library_media_drafts: 0,
      library_audio_versions: 0,
      library_grapheme_audio: 0,
      library_reviews: 0,
      syllables: 0,
      sentences: 0,
      // Git Issue #43: no UI text until the parent app's English file is imported.
      ui_texts: 0,
      library_snapshots: 0,
      library_snapshot_items: 0,
    });
  });

  and('I remember the contents of the database', async () => {
    remembered = await dump();
    expect(remembered.length).toBeGreaterThan(100);
  });

  then('the database should hold exactly the remembered contents', async () => {
    expect(await dump()).toBe(remembered);
  });

  and('every migration should be recorded once', async () => {
    const result = await db().execute<{ n: number; distinct: number }>(
      sql`select count(*)::int as n, count(distinct hash)::int as distinct from drizzle.__drizzle_migrations`,
    );
    expect(result.rows[0]).toEqual({ n: journalEntries(), distinct: journalEntries() });
  });

  when(/^the language "(.*)" is renamed "(.*)" in the database$/, async (code: string, name: string) => {
    await db().execute(sql`update languages set display_name = ${name} where code = ${code}`);
  });

  then(/^the language "(.*)" should still be named "(.*)"$/, async (code: string, name: string) => {
    const result = await db().execute<{ name: string }>(
      sql`select display_name as name from languages where code = ${code}`,
    );
    expect(result.rows[0]?.name).toBe(name);
  });

  and(/^the engine "(.*)" is deleted from the database$/, async (slug: string) => {
    await db().execute(sql`delete from engines where slug = ${slug}`);
  });

  and('an extra table is created in the database', async () => {
    await db().execute(sql`create table extra_thing (id integer)`);
  });

  and('the extra table should be gone', async () => {
    const result = await db().execute<{ found: string | null }>(sql`select to_regclass('public.extra_thing')::text as found`);
    expect(result.rows[0]?.found).toBeNull();
  });

  then(/^it should report "(.*)" and the database name without its password$/, (text: string) => {
    expect(report).toContain(text);
    expect(report).toContain(`database ${scratch?.name ?? '?'} on localhost:5432`);
    expect(report).not.toContain(':cms@');
  });

  when(/^I run "(.*)" against "(.*)"$/, async (command: string, url: string) => {
    await run(command, { DATABASE_URL: url });
  });

  when(/^I run "(.*)" without a DATABASE_URL$/, async (command: string) => {
    await run(command, {});
  });

  then(/^it should fail with "(.*)"$/, (text: string) => {
    expect(failure).toContain(text);
  });

  and(/^the message should not contain "(.*)"$/, (text: string) => {
    expect(failure).not.toContain(text);
  });

  and(/^a local object store directory holding (.*)$/, (list: string) => {
    objectsDir = mkdtempSync(path.join(tmpdir(), 'cl-reset-'));
    for (const [, key = ''] of list.matchAll(/"([^"]+)"/g)) {
      const file = path.join(objectsDir, key);
      mkdirSync(path.dirname(file), { recursive: true });
      writeFileSync(file, 'x');
    }
  });

  when(/^I run "(.*)" with that object store directory$/, async (command: string) => {
    await run(command, { DATABASE_URL: scratch?.url, OBJECT_STORE_DIR: objectsDir });
    expect(failure).toBeUndefined();
  });

  when(/^I run "(.*)" with the GCS driver and the bucket "(.*)"$/, async (command: string, bucket: string) => {
    await run(command, { DATABASE_URL: scratch?.url, OBJECT_STORE_DRIVER: 'gcs', GCS_CMS_BUCKET: bucket });
    expect(failure).toBeUndefined();
  });

  then(/^the object store directory should (not )?hold "(.*)"$/, (not: string | undefined, key: string) => {
    expect(existsSync(path.join(objectsDir ?? '', key))).toBe(!not);
  });

  then(/^the report should mention "(.*)"$/, (text: string) => {
    expect(report).toContain(text);
  });

  const FTM_FIXTURE = path.resolve(__dirname, '../../../features/phonics/__tests__/fixtures/ftm');

  and('an empty local object store directory', () => {
    objectsDir = mkdtempSync(path.join(tmpdir(), 'cl-ftm-objects-'));
  });

  when(/^I run "(.*)" with the FTM fixture folder and that object store directory$/, async (command: string) => {
    await run(command, { DATABASE_URL: scratch?.url, OBJECT_STORE_DIR: objectsDir, FTM_SOURCE_DIR: FTM_FIXTURE });
    expect(failure).toBeUndefined();
  });

  when(
    /^I run "(.*)" with the FTM fixture folder and that object store directory through a tunnel-shaped URL$/,
    async (command: string) => {
      await run(command, { DATABASE_URL: tunnelShaped(), OBJECT_STORE_DIR: objectsDir, FTM_SOURCE_DIR: FTM_FIXTURE });
    },
  );

  then('the object store directory should be empty', () => {
    expect(readdirSync(objectsDir ?? '')).toEqual([]);
  });

  when(/^I run "(.*)" with the FTM source folder "(.*)"$/, async (command: string, dir: string) => {
    objectsDir ??= mkdtempSync(path.join(tmpdir(), 'cl-ftm-objects-'));
    await run(command, { DATABASE_URL: scratch?.url, OBJECT_STORE_DIR: objectsDir, FTM_SOURCE_DIR: dir });
  });

  and(/^the table "(.*)" should hold (\d+) rows$/, async (table: string, n: string) => {
    const result = await db().execute<{ n: number }>(sql`select count(*)::int as n from ${sql.identifier(table)}`);
    expect(result.rows[0]?.n).toBe(Number(n));
  });

  /** `{cat}` in a key is the id of the word "cat". */
  const resolveKey = async (key: string): Promise<string> => {
    const match = /\{(\w+)\}/.exec(key);
    if (!match?.[1]) return key;
    const result = await db().execute<{ id: string }>(sql`select id from words where text = ${match[1]}`);
    return key.replace(match[0], result.rows[0]?.id ?? '?');
  };

  then(/^the object store directory should hold one recording in "(.*)"$/, async (dir: string) => {
    // The local store keeps the content type beside the file (`<file>.type`).
    const names = readdirSync(path.join(objectsDir ?? '', await resolveKey(dir))).filter((name) => !name.endsWith('.type'));
    expect(names).toEqual([expect.stringMatching(/^[0-9a-f-]{36}\.mp3$/)]);
  });

  /** Every file under the object store directory with its size and modification time. */
  const files = (dir: string, prefix = ''): string[] =>
    readdirSync(dir).flatMap((name) => {
      const full = path.join(dir, name);
      const stats = statSync(full);
      return stats.isDirectory() ? files(full, `${prefix}${name}/`) : [`${prefix}${name} ${String(stats.size)} ${String(stats.mtimeMs)}`];
    });

  let rememberedFiles: string[] = [];

  and('I remember the contents of the database and of the object store directory', async () => {
    remembered = await dump();
    rememberedFiles = files(objectsDir ?? '').sort();
    expect(rememberedFiles.length).toBeGreaterThan(0);
  });

  then('the database and the object store directory should hold exactly the remembered contents', async () => {
    expect(await dump()).toBe(remembered);
    expect(files(objectsDir ?? '').sort()).toEqual(rememberedFiles);
  });
};

autoBindSteps([loadFeature(featurePath(__dirname, 'scripts.db.feature'))], [steps]);
