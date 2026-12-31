import { copyFileSync, mkdirSync, mkdtempSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { sql } from 'drizzle-orm';
import { drizzle } from 'drizzle-orm/node-postgres';
import { autoBindSteps, loadFeature, type StepDefinitions } from 'jest-cucumber';
import pg from 'pg';
import { createScratchDatabase, eventually, TEST_CONNECT_TIMEOUT_MS, type ScratchDatabase } from '@test/support/database';
import { featurePath } from '@test/support/test-app';
import { graphemeAudioFingerprint, legacyFileFingerprint } from '@/shared/data/fingerprint';
import { createDatabase, type Database, type DatabaseHandle } from '../client';
import { DbCommandError, exitCodeOf } from '../exit-codes';
import { MIGRATIONS_FOLDER, runMigrations } from '../migrate';
import { DOWN_FOLDER, readJournal, type JournalEntry } from '../migrations';
import { formatRollback, migrationStatus, rollbackMigrations, type RollbackOptions } from '../rollback';
import { seedDatabase } from '../seed';

// Walking every migration up, down and up again on a fresh database takes a few seconds.
jest.setTimeout(120_000);

/** How long the after-scenario clean-up (closing the pool, dropping the scratch database) may take. */
const DROP_TIMEOUT_MS = 120_000;

/**
 * The `public` schema as Postgres describes it: every relation by kind, every column (relative order, type with
 * modifiers, nullability, default), constraint, index and enum type, sorted. Equal snapshots mean equal schemas.
 */
async function schemaSnapshot(db: Database): Promise<string> {
  const queries = [
    sql`select c.relkind::text || ' ' || c.relname as line from pg_class c
      where c.relnamespace = 'public'::regnamespace`,
    sql`select relname || '.' || attname || ' #' || position || ' ' || type || nullability || coalesce(' default ' || def, '') as line
      from (
        select c.relname, a.attname, row_number() over (partition by c.oid order by a.attnum) as position,
          format_type(a.atttypid, a.atttypmod) as type,
          case when a.attnotnull then ' not null' else '' end as nullability,
          pg_get_expr(d.adbin, d.adrelid) as def
        from pg_attribute a
        join pg_class c on c.oid = a.attrelid
        left join pg_attrdef d on d.adrelid = a.attrelid and d.adnum = a.attnum
        where c.relnamespace = 'public'::regnamespace and c.relkind in ('r', 'p', 'v', 'm')
          and a.attnum > 0 and not a.attisdropped
      ) columns`,
    sql`select conrelid::regclass::text || ' ' || conname || ' ' || pg_get_constraintdef(oid) as line
      from pg_constraint where connamespace = 'public'::regnamespace`,
    sql`select tablename || ' ' || indexname || ' ' || indexdef as line from pg_indexes where schemaname = 'public'`,
    sql`select t.typname || ' ' || string_agg(e.enumlabel, ',' order by e.enumsortorder) as line
      from pg_type t join pg_enum e on e.enumtypid = t.oid
      where t.typnamespace = 'public'::regnamespace group by t.typname`,
  ];
  const lines: string[] = [];
  for (const query of queries) {
    const result = await db.execute<{ line: string }>(query);
    lines.push(...result.rows.map((row) => row.line));
  }
  return lines.sort().join('\n');
}

/** A copy of `drizzle/` whose journal stops after `count` entries (same SQL, hashes and `when`). */
function truncatedFolder(root: string, source: string, count: number): string {
  const dir = path.join(root, `upto-${String(count)}`);
  mkdirSync(path.join(dir, 'meta'), { recursive: true });
  for (const name of readdirSync(source).filter((file) => file.endsWith('.sql'))) {
    copyFileSync(path.join(source, name), path.join(dir, name));
  }
  const entries = readJournal(source).slice(0, count).map(({ idx, tag, when }) => ({ idx, version: '7', when, tag, breakpoints: true }));
  writeFileSync(path.join(dir, 'meta/_journal.json'), JSON.stringify({ version: '7', dialect: 'postgresql', entries }));
  return dir;
}

interface ExtraMigration {
  tag: string;
  up: string;
  down: string;
}

/** A copy of `drizzle/` (ups, downs, journal) with extra migrations after the last one. */
function extendedFolder(root: string, extras: ExtraMigration[]): string {
  const dir = path.join(root, 'extended');
  mkdirSync(path.join(dir, 'meta'), { recursive: true });
  mkdirSync(path.join(dir, DOWN_FOLDER), { recursive: true });
  for (const name of readdirSync(MIGRATIONS_FOLDER).filter((file) => file.endsWith('.sql'))) {
    copyFileSync(path.join(MIGRATIONS_FOLDER, name), path.join(dir, name));
  }
  for (const name of readdirSync(path.join(MIGRATIONS_FOLDER, DOWN_FOLDER))) {
    copyFileSync(path.join(MIGRATIONS_FOLDER, DOWN_FOLDER, name), path.join(dir, DOWN_FOLDER, name));
  }
  const journal = readJournal(MIGRATIONS_FOLDER);
  const last = journal.at(-1)?.when ?? 0;
  const entries = [
    ...journal,
    ...extras.map((extra, index) => ({ idx: journal.length + index, tag: extra.tag, when: last + 1_000 * (index + 1) })),
  ].map(({ idx, tag, when }) => ({ idx, version: '7', when, tag, breakpoints: true }));
  writeFileSync(path.join(dir, 'meta/_journal.json'), JSON.stringify({ version: '7', dialect: 'postgresql', entries }));
  for (const extra of extras) {
    writeFileSync(path.join(dir, `${extra.tag}.sql`), extra.up);
    writeFileSync(path.join(dir, DOWN_FOLDER, `${extra.tag}.sql`), extra.down);
  }
  return dir;
}

const probe = (tag: string, down: string): ExtraMigration => ({
  tag,
  up: `CREATE TABLE "${tag.replace(/^\d+_/, '')}_${tag.slice(0, 4)}" ("id" integer);`,
  down,
});
const workingDown = (tag: string): string => {
  const table = `${tag.replace(/^\d+_/, '')}_${tag.slice(0, 4)}`;
  return `-- guard: table ${table}\nDROP TABLE "${table}";`;
};

const steps: StepDefinitions = ({ given, when, then, and }) => {
  let scratch: ScratchDatabase | undefined;
  let inspect: DatabaseHandle | undefined;
  let root: string | undefined;
  let folder: string | undefined;
  let report: string | undefined;
  let failure: unknown;
  let remembered = '';
  let mismatches: { down: string[]; up: string[]; rows: string[]; walked: number } = { down: [], up: [], rows: [], walked: 0 };
  let concurrent: string[] = [];

  // T008: a second session with an open transaction, and a rollback started but not awaited.
  let other: pg.Client | undefined;
  let pending: Promise<unknown> | undefined;

  afterEach(async () => {
    // Before the scratch database is dropped (WITH (FORCE) would cut this session off).
    await pending;
    await other?.end();
    other = undefined;
    pending = undefined;
    if (root) rmSync(root, { recursive: true, force: true });
    root = undefined;
    folder = undefined;
    await inspect?.close();
    await scratch?.drop();
    inspect = undefined;
    scratch = undefined;
  }, DROP_TIMEOUT_MS);

  const db = (): Database => {
    if (!inspect) throw new Error('No database');
    return inspect.db;
  };
  const tmp = (): string => {
    root ??= mkdtempSync(path.join(tmpdir(), 'cl-rollback-'));
    return root;
  };

  given('an empty local database', async () => {
    // A second "empty local database" in one scenario replaces the first: drop it, never leak it (spec 016 T013).
    await inspect?.close();
    await scratch?.drop();
    scratch = await createScratchDatabase();
    inspect = createDatabase({ url: scratch.url, poolMax: 2, idleMs: 1_000, connectTimeoutMs: TEST_CONNECT_TIMEOUT_MS });
    report = undefined;
    failure = undefined;
    remembered = '';
  });

  const rollback = async (options: RollbackOptions): Promise<void> => {
    report = undefined;
    failure = undefined;
    try {
      report = formatRollback(await rollbackMigrations(db(), options));
    } catch (error: unknown) {
      failure = error;
    }
  };

  const trackingRows = async (): Promise<number> => {
    const result = await db().execute<{ n: number }>(sql`select count(*)::int as n from drizzle.__drizzle_migrations`);
    return result.rows[0]?.n ?? -1;
  };

  when('I walk the journal: migrate to each migration, roll it back one step, and migrate to it again', async () => {
    const journal: JournalEntry[] = readJournal(MIGRATIONS_FOLDER);
    let previous = await schemaSnapshot(db());
    mismatches = { down: [], up: [], rows: [], walked: 0 };
    for (let count = 1; count <= journal.length; count += 1) {
      const tag = journal[count - 1]?.tag ?? '?';
      const upTo = truncatedFolder(tmp(), MIGRATIONS_FOLDER, count);
      await runMigrations(db(), upTo);
      const migrated = await schemaSnapshot(db());
      if ((await trackingRows()) !== count) mismatches.rows.push(`${tag}: after up`);

      await rollbackMigrations(db(), { target: { steps: 1 } });
      if ((await schemaSnapshot(db())) !== previous) mismatches.down.push(tag);
      if ((await trackingRows()) !== count - 1) mismatches.rows.push(`${tag}: after down`);

      await runMigrations(db(), upTo);
      if ((await schemaSnapshot(db())) !== migrated) mismatches.up.push(tag);
      if ((await trackingRows()) !== count) mismatches.rows.push(`${tag}: after the second up`);
      previous = migrated;
      mismatches.walked += 1;
    }
  });

  then('every migration should have been walked', () => {
    expect(mismatches.walked).toBe(readJournal(MIGRATIONS_FOLDER).length);
  });

  and('after each rollback the schema should equal the schema migrated to the previous migration', () => {
    expect(mismatches.down).toEqual([]);
  });

  and('after each second migrate the schema should equal the schema after the first', () => {
    expect(mismatches.up).toEqual([]);
  });

  and('after each step the tracking table should hold one row per migration up to it', () => {
    expect(mismatches.rows).toEqual([]);
  });

  given('the database is migrated', async () => {
    await runMigrations(db());
  });

  given('the database is migrated and seeded', async () => {
    await runMigrations(db());
    await seedDatabase(db());
  });

  when('I migrate', async () => {
    await runMigrations(db());
  });

  and('I remember the schema', async () => {
    remembered = await schemaSnapshot(db());
    expect(remembered.length).toBeGreaterThan(0);
  });

  then('the schema should equal the remembered schema', async () => {
    expect(await schemaSnapshot(db())).toBe(remembered);
  });

  then('the public schema should hold nothing', async () => {
    expect(await schemaSnapshot(db())).toBe('');
  });

  then(/^the tracking table should hold (\d+) rows$/, async (count: string) => {
    expect(await trackingRows()).toBe(Number(count));
  });

  and('every migration should be recorded once', async () => {
    const result = await db().execute<{ n: number; distinct: number }>(
      sql`select count(*)::int as n, count(distinct created_at)::int as distinct from drizzle.__drizzle_migrations`,
    );
    const count = readJournal(MIGRATIONS_FOLDER).length;
    expect(result.rows[0]).toEqual({ n: count, distinct: count });
  });

  const withFolder = (options: RollbackOptions): RollbackOptions => (folder ? { ...options, folder } : options);

  when(/^I roll back to "([^"]*)"$/, async (to: string) => {
    await rollback({ target: { to } });
  });

  when(/^I roll back to "([^"]*)" allowing data loss$/, async (to: string) => {
    await rollback({ target: { to }, allowDataLoss: true });
  });

  when(/^I roll back to "([^"]*)" as a dry run$/, async (to: string) => {
    await rollback({ target: { to }, dryRun: true });
  });

  when(/^I roll back to "([^"]*)" with that folder$/, async (to: string) => {
    await rollback(withFolder({ target: { to } }));
  });

  then(/^the report should be "(.*)"$/, (text: string) => {
    expect(failure).toBeUndefined();
    expect(report).toBe(text);
  });

  then(/^the report should mention "(.*)"$/, (text: string) => {
    expect(failure).toBeUndefined();
    expect(report).toContain(text);
  });

  then(/^it should be refused with exit code (\d+) and "(.*)"$/, (code: string, text: string) => {
    expect(failure).toBeInstanceOf(Error);
    expect(exitCodeOf(failure)).toBe(Number(code));
    expect((failure as Error).message).toContain(text);
  });

  and(/^the refusal should mention "(.*)"$/, (text: string) => {
    expect((failure as Error).message).toContain(text);
  });

  and('the refusal should be one line', () => {
    expect((failure as Error).message).not.toMatch(/[\r\n]/);
  });

  and(/^its details should list "(.*)"$/, (line: string) => {
    expect(failure instanceof DbCommandError ? failure.details?.split('\n') : []).toContain(line);
  });

  then(/^the status head should be "(.*)"$/, async (head: string) => {
    expect((await migrationStatus(db())).head).toBe(head);
  });

  then(
    /^the status should be head "(.*)", (\d+) applied of (\d+), pending "(.*)"$/,
    async (head: string, applied: string, known: string, pending: string) => {
      const status = await migrationStatus(db());
      const range = status.pending.length > 0 ? `${status.pending[0] ?? ''} … ${status.pending.at(-1) ?? ''}` : '';
      expect({ head: status.head, applied: status.applied, known: status.known, pending: range, unknown: status.unknown }).toEqual({
        head,
        applied: Number(applied),
        known: Number(known),
        pending,
        unknown: 0,
      });
    },
  );

  and('the users are removed', async () => {
    // CLT-185: every user has an id, guarded by the down of 0031_user_ids; without users it holds no data.
    await db().execute(sql`delete from users`);
  });

  and('the seeded schema versions and activations are removed', async () => {
    // Spec 017: the seed holds Feed The Monster's version 1 (app_schema_versions, app_schema_activations and the
    // apps.active_schema_id pointer) and the starter's content version (app_content_versions, app_contents.synced_at),
    // all guarded by the down of 0014_schema_builder.
    await db().execute(sql`delete from app_content_references`);
    await db().execute(sql`delete from app_content_versions`);
    await db().execute(sql`update app_contents set synced_at = null`);
    await db().execute(sql`delete from app_schema_activations`);
    await db().execute(sql`delete from app_schema_versions`);
    await db().execute(sql`update apps set active_schema_id = null`);
    // Spec 019: the seed also registers every phonics asset (library_assets, guarded by the down of 0017).
    await db().execute(sql`delete from library_assets`);
  });

  and(/^the language "(.*)" has (status|script|direction) "(.*)"$/, async (code: string, column: string, value: string) => {
    await db().execute(sql`update languages set ${sql.identifier(column)} = ${value} where code = ${code}`);
  });

  then(/^the default of the column "(.*)\.(.*)" should be "(.*)"$/, async (table: string, column: string, expected: string) => {
    // Git Issue #73: the down of 0035 only moves languages.status's default back.
    const result = await db().execute<{ column_default: string | null }>(
      sql`select column_default from information_schema.columns where table_schema = 'public' and table_name = ${table} and column_name = ${column}`,
    );
    expect(result.rows[0]?.column_default).toBe(expected);
  });

  and(/^the language "(.*)" should still have status "(.*)"$/, async (code: string, status: string) => {
    const result = await db().execute<{ status: string }>(sql`select status from languages where code = ${code}`);
    expect(result.rows[0]?.status).toBe(status);
  });

  and(/^a content item records an extracted pack of (\d+) bytes$/, async (bytes: string) => {
    await db().execute(sql`update content_items set pack_bytes = ${Number(bytes)} where id = (select id from content_items limit 1)`);
  });

  and(/^the app "(.*)" is linked to the engine "(.*)"$/, async (name: string, slug: string) => {
    await db().execute(sql`update apps set engine_slug = ${slug} where name = ${name}`);
  });

  and(/^the engine "(.*)" is not cacheable$/, async (slug: string) => {
    await db().execute(sql`update engines set cacheable = false where slug = ${slug}`);
  });

  and(/^an app override for "(.*)" "(.*)" is stored$/, async (langCode: string, appKey: string) => {
    await db().execute(sql`insert into language_app_overrides (lang_code, app_key, state, updated_at) values (${langCode}, ${appKey}, 'off', now())`);
  });

  // #121: a manifest with one game.
  and(/^a game manifest for "(.*)" with one game is stored$/, async (langCode: string) => {
    await db().execute(
      sql`insert into game_manifests (id, purpose, lang_code, name, created_at, created_by, updated_at, updated_by) values ('m-1', 'language', ${langCode}, 'Manifest', now(), 'system', now(), 'system')`,
    );
    await db().execute(
      sql`insert into game_manifest_entries (manifest_id, app_key, engine_slug, position, lang_item_id, updated_at, updated_by) values ('m-1', 'ftm', 'ftm', 1, 'item-1', now(), 'system')`,
    );
  });

  // Git Issue #65: a group that lists a manifest.
  and(/^the group "(.*)" is stored with a manifest$/, async (code: string) => {
    await db().execute(
      sql`insert into groups (id, code, name, created_at, created_by, updated_at, updated_by) values ('g-1', ${code}, 'Pilot', now(), 'system', now(), 'system')`,
    );
    await db().execute(sql`insert into group_manifests (group_id, lang_code, manifest_id, given_at, given_by) values ('g-1', 'sw', 'm-1', now(), 'system')`);
  });

  // Git Issue #58: what a Publish was made from, and where an upload came from.
  and('a Publish with its provenance and an upload with its checksum and role are stored', async () => {
    await db().execute(
      sql`insert into revisions (number, state, started_by, bucket, started_at, warnings, provenance) values (1, 'published', 'editor@curiouslearning.org', 'memory', now(), '[]', '[]')`,
    );
    await db().execute(sql`update content_items set sha256 = repeat('a', 64), uploaded_role = 'user' where kind = 'engine'`);
  });

  // Git Issue #62: a review assignment with its check.
  and(/^a review assignment in "(.*)" with one check is stored$/, async (languageCode: string) => {
    await db().execute(
      sql`insert into review_assignments (id, kind, language_code, title, checklist, reviewer_id, due_on, created_at, created_by) values ('a-1', 'asset', ${languageCode}, 'Words', 'text', 'u-1', '2027-01-15', now(), 'system')`,
    );
    await db().execute(sql`insert into review_assignment_checks (id, assignment_id, position, place, asset_id, asset_type, subject) values ('c-1', 'a-1', 1, 0, 'w-1', 'word', 'text')`);
  });

  // #122: a manifest out of the column's default (the down of 0039 guards it).
  and(/^the game manifest "(.*)" is put in the state "(.*)"$/, async (id: string, state: string) => {
    await db().execute(sql`update game_manifests set state = ${state} where id = ${id}`);
  });

  // Git Issue #120: a draft (the down of 0041 guards its table).
  and(/^a pending draft of the content "(.*)" is stored$/, async (contentId: string) => {
    await db().execute(
      sql`insert into app_content_drafts (id, content_id, app_id, schema_id, schema_version, data, has_references, source, status, created_at, created_by)
          select gen_random_uuid()::text, v.content_id, v.app_id, v.schema_id, v.schema_version, v.data, false, 'editor', 'pending', now(), 'ai@curiouslearning.org'
          from app_content_versions v where v.content_id = ${contentId} limit 1`,
    );
  });

  // Git Issue #83: a media draft (the down of 0042 guards its table).
  and(/^a pending media draft of the grapheme "(.*)" is stored$/, async (graphemeId: string) => {
    await db().execute(
      sql`insert into library_media_drafts (id, asset_id, asset_type, field, slot, language_code, object_key, content_type, fingerprint, bytes, status, created_at, created_by)
          values (gen_random_uuid()::text, ${graphemeId}, 'grapheme', 'image', ${`${graphemeId}:image`}, 'en', ${`graphemes/${graphemeId}/drafts/d.png`}, 'image/png', 'fp', 64, 'pending', now(), 'ai@curiouslearning.org')`,
    );
  });

  // Git Issue #40: a review (the down of 0047 guards its table).
  and(/^a review of the grapheme "(.*)" is stored$/, async (graphemeId: string) => {
    await db().execute(
      sql`insert into library_reviews (id, asset_id, language_code, state, via, created_at, created_by)
          values (gen_random_uuid()::text, ${graphemeId}, 'en', 'aiChecked', 'bearer', now(), 'ai@curiouslearning.org')`,
    );
  });

  // Git Issue #39: a grapheme's sound and a syllable whose recordings have no fingerprint, a sentence's with one, and a
  // word's that came from an accepted draft. The registry holds the grapheme's fingerprint as the code derives it.
  const LEGACY_AT = '2026-03-04T05:06:07.089Z';
  const legacySound = legacyFileFingerprint('graphemes/g9/audio.mp3', 'audio/mpeg', new Date(LEGACY_AT));

  when('recordings are stored the way the previous image stores them', async () => {
    const at = sql`${LEGACY_AT}::timestamptz`;
    await db().execute(sql`insert into graphemes (id, language_code, text, created_at, updated_at) values ('g9', 'xx', 'q', ${at}, ${at})`);
    await db().execute(sql`insert into grapheme_sounds (id, grapheme_id, phoneme_id, audio_key, audio_type, sort_order, created_at, updated_at)
      values ('s8', 'g9', 'p8', null, null, 0, ${at}, ${at}), ('s9', 'g9', 'p9', 'graphemes/g9/audio.mp3', 'audio/mpeg', 1, ${at}, ${at})`);
    await db().execute(sql`insert into library_assets (id, language_code, asset_type, key, text, content_fingerprint, audio_fingerprint, created_at, updated_at)
      values ('g9', 'xx', 'grapheme', 'xx.grapheme.q', 'q', 'c', ${graphemeAudioFingerprint([null, legacySound])}, ${at}, ${at})`);
    await db().execute(sql`insert into syllables (id, language_code, text, audio_key, audio_type, created_at, updated_at) values ('y9', 'xx', 'qa', 'syllables/y9/audio.mp3', 'audio/mpeg', ${at}, ${at})`);
    await db().execute(sql`insert into sentences (id, language_code, text, audio_key, audio_type, audio_fingerprint, audio_bytes, created_at, updated_at)
      values ('n9', 'xx', 'qa qa', 'sentences/n9/audio.mp3', 'audio/mpeg', 'fp-n9', 9, ${at}, ${at})`);
    await db().execute(sql`insert into words (id, language_code, text, audio_key, audio_type, audio_fingerprint, audio_bytes, created_at, updated_at)
      values ('w9', 'xx', 'qaq', 'words/w9/drafts/d9.mp3', 'audio/mpeg', 'fp-w9', 7, ${at}, ${at})`);
    await db().execute(sql`insert into library_media_drafts (id, asset_id, asset_type, field, slot, language_code, object_key, content_type, fingerprint, bytes, status, created_at, created_by, reviewed_by, reviewed_at)
      values ('d9', 'w9', 'word', 'audio', 'w9:audio', 'xx', 'words/w9/drafts/d9.mp3', 'audio/mpeg', 'fp-w9', 7, 'accepted', ${at}, 'ai@curiouslearning.org', 'editor@curiouslearning.org', ${at})`);
  });

  then('the audio versions should be:', async (rows: Record<string, string>[]) => {
    const { rows: stored } = await db().execute<{ slot: string; version: number; object_key: string; fingerprint: string; bytes: number | null; uploaded_by: string | null; undated: boolean }>(
      sql`select slot, version, object_key, fingerprint, bytes, uploaded_by, uploaded_at is null as undated from library_audio_versions order by slot`,
    );
    expect(
      stored.map((row) => ({
        slot: row.slot,
        version: String(row.version),
        objectKey: row.object_key,
        fingerprint: /^[0-9a-f]{64}$/.test(row.fingerprint) ? 'legacy' : row.fingerprint,
        bytes: String(row.bytes ?? ''),
        uploadedBy: row.uploaded_by ?? '',
      })),
    ).toEqual(rows);
    // The date is known exactly where the uploader is.
    expect(stored.every((row) => row.undated === (row.uploaded_by === null))).toBe(true);
  });

  and(/^the sound "(.*)" should keep the fingerprint the code gave it before$/, async (soundId: string) => {
    const { rows } = await db().execute(
      sql`select s.audio_fingerprint, v.fingerprint from grapheme_sounds s join library_audio_versions v on v.sound_id = s.id where s.id = ${soundId}`,
    );
    expect(rows).toEqual([{ audio_fingerprint: legacySound, fingerprint: legacySound }]);
  });

  and(/^the grapheme "(.*)"'s registered audio fingerprint should lead to the sound "(.*)"$/, async (graphemeId: string, soundId: string) => {
    const { rows } = await db().execute(
      sql`select g.sounds from library_grapheme_audio g join library_assets a on a.audio_fingerprint = g.fingerprint where a.id = ${graphemeId} and g.grapheme_id = a.id`,
    );
    expect(rows).toEqual([{ sounds: [{ soundId, fingerprint: legacySound }] }]);
  });

  // Git Issue #61: an outside reviewer, as `POST /api/users` stores one when no language was given.
  and('a reviewer who covers no language is stored', async () => {
    await db().execute(sql`insert into users (email, role, review_languages, created_at) values ('reviewer@example.org', 'asset-reviewer', '[]', now())`);
  });

  // #121 T042: the manifests' one-time start-up step, recorded as done.
  and(/^the manifests' start-up step "(.*)" is recorded$/, async (name: string) => {
    await db().execute(sql`insert into game_manifest_steps (name, done_at) values (${name}, now())`);
  });

  // Git Issue #63: one line of the audit log.
  and('an audit entry is stored', async () => {
    await db().execute(
      sql`insert into audit_entries (id, kind, outcome, at, actor_user_id, actor_email, languages, manifests) values ('a1', 'publish', 'succeeded', now(), 'u1', 'editor@curiouslearning.org', '[]', '[]')`,
    );
  });

  // Git Issue #118: one change through REST.
  and('a change entry is stored', async () => {
    await db().execute(
      sql`insert into audit_entries (id, kind, outcome, at, actor_user_id, actor_email, languages, manifests, via, operation, path, status, records, token_id) values ('c1', 'change', 'succeeded', now(), 'u1', 'editor@curiouslearning.org', '[]', '[]', 'bearer', 'PATCH /api/words/{id}', '/api/words/w1', 200, array['w1'], 't1')`,
    );
  });

  // Git Issue #178: a person given a reviewer role.
  and("a change of a person's access is stored", async () => {
    await db().execute(
      sql`insert into audit_entries (id, kind, outcome, at, actor_user_id, actor_email, languages, manifests, via, operation, path, status, records, access) values ('c2', 'change', 'succeeded', now(), 'u1', 'admin@curiouslearning.org', '[]', '[]', 'session', 'PATCH /api/users/{email}', '/api/users/{email}', 200, array['u2'], '{"before":{"role":"user","reviewLanguages":[]},"after":{"role":"asset-reviewer","reviewLanguages":["fr"]}}')`,
    );
  });

  // Git Issue #119: one schema an upload proposed.
  and('a schema proposal is stored', async () => {
    await db().execute(
      sql`insert into app_schema_proposals (app_id, content_item_id, engine_slug, definition, warnings, uploaded_by, created_at) values ('ftm', 'item-1', 'ftm', '{}', '[]', 'admin@curiouslearning.org', now())`,
    );
  });

  and(/^an OAuth client "(.*)" is registered$/, async (id: string) => {
    await db().execute(sql`insert into mcp_oauth_clients (id, client_name, redirect_uris, created_at) values (${id}, 'Claude', '[]', now())`);
  });

  // CLT-129 POC: a game's list and a book's list at the same revision, the case one unique (engine, revision) could not hold.
  and(/^requirements lists are saved for the engine "(.*)" and its book "(.*)"$/, async (engine: string, core: string) => {
    await db().execute(
      sql`insert into engine_requirement_versions (id, engine_slug, core_slug, revision, note, rules, source, created_at, created_by) values ('r-engine', ${engine}, '', 1, '', '[]', 'admin', now(), 'ada@example.org'), ('r-core', ${engine}, ${core}, 1, '', '[]', 'admin', now(), 'ada@example.org')`,
    );
  });

  and(/^the image of the letter "(.*)" in "(.*)" is stored with (\d+) bytes$/, async (text: string, language: string, bytes: string) => {
    await db().execute(
      sql`update graphemes set image_key = 'graphemes/x/image.png', image_type = 'image/png', image_bytes = ${Number(bytes)} where language_code = ${language} and text = ${text}`,
    );
  });

  and(/^the UI text "(.*)" "(.*)" is stored in "(.*)"$/, async (uiKey: string, text: string, languageCode: string) => {
    // Git Issue #43: a stored UI text is what the down of 0033_ui_texts guards.
    await db().execute(
      sql`insert into ui_texts (id, language_code, ui_key, text, position, created_at, updated_at) values ('ui-1', ${languageCode}, ${uiKey}, ${text}, 0, now(), now())`,
    );
  });

  and(/^revision (\d+) is stored as a rollback of revision (\d+)$/, async (number: string, target: string) => {
    await db().execute(
      sql`insert into revisions (number, state, started_by, bucket, started_at, warnings, rollback_of) values (${Number(number)}, 'failed', 'ada@example.org', 'memory', now(), '[]', ${Number(target)})`,
    );
  });

  and(/^a deletion of the pack version "(.*)" is pending$/, async (id: string) => {
    await db().execute(sql`insert into pending_pack_deletions (item_id, deleted_by, deleted_at) values (${id}, 'ada@example.org', now())`);
  });

  and('the token ends are removed', async () => {
    // Git Issue #70: the seed's MCP tokens store their end (mcp_tokens.expires_at), guarded with sessions.expires_at
    // by the down of 0034_session-token-expiry; without stored ends neither holds data.
    await db().execute(sql`update mcp_tokens set expires_at = null`);
    await db().execute(sql`update sessions set expires_at = null`);
  });

  and('a session with an end is stored', async () => {
    await db().execute(
      sql`insert into sessions (id, email, created_at, expires_at) values ('s-end', 'ada@example.org', now(), now() + interval '1 day')`,
    );
  });

  and(/^a session with the name "(.*)" is stored$/, async (name: string) => {
    await db().execute(sql`insert into sessions (id, email, created_at, name) values ('s1', 'ada@example.org', now(), ${name})`);
  });

  given(/^a migrations folder with an extra migration "(.*)" whose down is irreversible$/, (tag: string) => {
    folder = extendedFolder(tmp(), [
      probe(tag, '-- irreversible: the up cannot be undone\n-- 1. drop the probe table by hand\n-- 2. delete its tracking row'),
    ]);
  });

  given(/^a migrations folder with an extra migration "(.*)" whose down works$/, (tag: string) => {
    folder = extendedFolder(tmp(), [probe(tag, workingDown(tag))]);
  });

  given(
    /^a migrations folder with extra migrations "(.*)" whose down fails and "(.*)" whose down works$/,
    (failing: string, working: string) => {
      folder = extendedFolder(tmp(), [
        probe(failing, `${workingDown(failing)}\n--> statement-breakpoint\n-- guard: table no_such_table\nDROP TABLE "no_such_table";`),
        probe(working, workingDown(working)),
      ]);
    },
  );

  given(/^a migrations folder with an extra migration "(.*)" whose down is "(.*)"$/, (tag: string, down: string) => {
    folder = extendedFolder(tmp(), [probe(tag, down.replace(/\\"/g, '"'))]);
  });

  and(/^the down file of "(.*)" is removed from that folder$/, (tag: string) => {
    rmSync(path.join(folder ?? '', DOWN_FOLDER, `${tag}.sql`));
  });

  and('the database is migrated with that folder', async () => {
    await runMigrations(db(), folder);
  });

  when(/^two rollbacks to "(.*)" run at the same time$/, async (to: string) => {
    const clients = [0, 1].map(() => createDatabase({ url: scratch?.url ?? '', poolMax: 1, idleMs: 1_000, connectTimeoutMs: TEST_CONNECT_TIMEOUT_MS }));
    try {
      await Promise.all(clients.map((client) => client.ping()));
      const reports = await Promise.all(clients.map((client) => rollbackMigrations(client.db, { target: { to } })));
      concurrent = reports.map(formatRollback).sort();
    } finally {
      await Promise.all(clients.map((client) => client.close()));
    }
  });


  and(/^another session has stored, but not committed, a session with the name "(.*)"$/, async (name: string) => {
    const client = new pg.Client({ connectionString: scratch?.url ?? '' });
    client.on('error', () => undefined);
    await client.connect();
    other = client;
    await client.query('begin');
    await client.query(`insert into sessions (id, email, created_at, name) values ('s1', 'ada@example.org', now(), $1)`, [name]);
  });

  when(/^I start a rollback to "(.*)"$/, (to: string) => {
    pending = rollbackMigrations(db(), { target: { to } }).then(
      (result) => result,
      (error: unknown) => error,
    );
  });

  and("the rollback waits for the other session's lock", async () => {
    await eventually(async () => {
      const result = await db().execute<{ n: number }>(
        sql`select count(*)::int as n from pg_stat_activity
          where datname = current_database() and wait_event_type = 'Lock' and pid <> pg_backend_pid()`,
      );
      expect(result.rows[0]?.n).toBe(1);
    }, { timeoutMs: 10_000 });
  });

  and('the other session commits', async () => {
    await other?.query('commit');
  });

  then(/^the rollback should be refused with exit code (\d+) and "(.*)"$/, async (code: string, text: string) => {
    const outcome = await pending;
    expect(outcome).toBeInstanceOf(DbCommandError);
    expect(exitCodeOf(outcome)).toBe(Number(code));
    expect((outcome as Error).message).toContain(text);
  });

  and(/^the session "(.*)" should still be named "(.*)"$/, async (id: string, name: string) => {
    const result = await db().execute<{ name: string | null }>(sql`select name from sessions where id = ${id}`);
    expect(result.rows[0]?.name).toBe(name);
  });

  given('another session holds the migrations lock', async () => {
    const client = new pg.Client({ connectionString: scratch?.url ?? '' });
    client.on('error', () => undefined);
    await client.connect();
    other = client;
    await client.query(`select pg_advisory_lock(hashtext('cms.migrations'))`);
  });

  when('I start migrating', () => {
    pending = runMigrations(db()).then(
      () => undefined,
      (error: unknown) => error,
    );
  });

  and('migrate waits for the migrations lock', async () => {
    await eventually(async () => {
      const result = await db().execute<{ n: number }>(
        sql`select count(*)::int as n from pg_stat_activity
          where datname = current_database() and wait_event_type = 'Lock' and wait_event = 'advisory' and pid <> pg_backend_pid()`,
      );
      expect(result.rows[0]?.n).toBe(1);
    }, { timeoutMs: 10_000 });
  });

  then('no table should exist yet', async () => {
    expect(await schemaSnapshot(db())).toBe('');
  });

  when('the other session releases the migrations lock', async () => {
    await other?.query(`select pg_advisory_unlock(hashtext('cms.migrations'))`);
  });

  and('migrating finishes', async () => {
    expect(await pending).toBeUndefined();
  });

  // T016: migrate on its own connections, recording every notice Postgres sends them.
  let notices: string[] = [];
  let migrateOutcomes: unknown[] = [];

  when('two migrates run at the same time', async () => {
    notices = [];
    const pools = [0, 1].map(() => {
      const pool = new pg.Pool({ connectionString: scratch?.url ?? '', max: 1 });
      pool.on('connect', (client) => {
        client.on('notice', (notice) => notices.push(notice.message ?? ''));
      });
      return pool;
    });
    try {
      migrateOutcomes = await Promise.all(
        pools.map((pool) =>
          runMigrations(drizzle({ client: pool })).then(
            () => undefined,
            (error: unknown) => error,
          ),
        ),
      );
    } finally {
      await Promise.all(pools.map((pool) => pool.end()));
    }
  });

  then('both migrates should succeed', () => {
    expect(migrateOutcomes).toEqual([undefined, undefined]);
  });

  and('Postgres should not have warned about a transaction', () => {
    expect(notices.filter((message) => message.includes('transaction'))).toEqual([]);
  });

  and('the migrations lock should be free', async () => {
    const result = await db().execute<{ n: number }>(
      sql`select count(*)::int as n from pg_locks
        where locktype = 'advisory' and database = (select oid from pg_database where datname = current_database())`,
    );
    expect(result.rows[0]?.n).toBe(0);
  });

  and(
    /^a migrations folder with an extra migration "(.*)" that works and "(.*)" whose up fails$/,
    (working: string, failing: string) => {
      const failingUp = probe(failing, workingDown(failing));
      folder = extendedFolder(tmp(), [
        probe(working, workingDown(working)),
        { ...failingUp, up: `${failingUp.up}\n--> statement-breakpoint\nSELECT 1 / 0;` },
      ]);
    },
  );

  when('I migrate with that folder', async () => {
    failure = undefined;
    try {
      await runMigrations(db(), folder);
    } catch (error: unknown) {
      failure = error;
    }
  });

  when('I migrate over a single client connection', async () => {
    const client = new pg.Client({ connectionString: scratch?.url ?? '' });
    await client.connect();
    try {
      await runMigrations(drizzle({ client }));
    } finally {
      await client.end();
    }
  });

  let poolSize = -1;
  when('I migrate with a lock timeout', async () => {
    const pool = new pg.Pool({ connectionString: scratch?.url ?? '', max: 1, options: '-c lock_timeout=200' });
    failure = undefined;
    try {
      await runMigrations(drizzle({ client: pool }));
    } catch (error: unknown) {
      failure = error;
    } finally {
      poolSize = pool.totalCount;
      await pool.end();
    }
  });

  and('the migrate pool should hold no connection', () => {
    expect(poolSize).toBe(0);
  });

  // Git Issue #200: a table lock held by a long query, on a folder of its own.
  let lockFolder = '';
  let ownLockTimeout = '';

  given('a migrations folder whose second migration alters a table', () => {
    lockFolder = tmp();
    mkdirSync(path.join(lockFolder, 'meta'));
    const entries = ['0000_held', '0001_alter'].map((tag, idx) => ({ idx, version: '7', when: idx + 1, tag, breakpoints: true }));
    writeFileSync(path.join(lockFolder, 'meta', '_journal.json'), JSON.stringify({ version: '7', dialect: 'postgresql', entries: entries.slice(0, 1) }));
    writeFileSync(path.join(lockFolder, '0000_held.sql'), 'CREATE TABLE "held" ("id" text);');
    writeFileSync(path.join(lockFolder, '0001_alter.sql'), 'CREATE TABLE "added" ("id" text);\n--> statement-breakpoint\nALTER TABLE "held" ADD COLUMN "more" text;');
    writeFileSync(path.join(lockFolder, 'meta', 'full.json'), JSON.stringify({ version: '7', dialect: 'postgresql', entries }));
  });

  and('only its first migration is applied', async () => {
    await runMigrations(db(), lockFolder);
    copyFileSync(path.join(lockFolder, 'meta', 'full.json'), path.join(lockFolder, 'meta', '_journal.json'));
  });

  and('another session is reading that table', async () => {
    const client = new pg.Client({ connectionString: scratch?.url ?? '' });
    client.on('error', () => undefined);
    await client.connect();
    other = client;
    await client.query('begin');
    await client.query('select * from "held"');
  });

  when(/^I migrate that folder with a lock timeout of (\d+) ms$/, async (ms: string) => {
    const pool = new pg.Pool({ connectionString: scratch?.url ?? '', max: 1 });
    try {
      const outcome = runMigrations(drizzle({ client: pool }), lockFolder, { lockTimeoutMs: Number(ms) }).then(
        () => undefined,
        (error: unknown) => error,
      );
      let timer: NodeJS.Timeout | undefined;
      const stillWaiting = new Promise<string>((resolve) => {
        timer = setTimeout(() => {
          resolve('still waiting');
        }, 10_000);
      });
      failure = await Promise.race([outcome, stillWaiting]);
      clearTimeout(timer);
      // Lets a migrate that is still waiting finish, so the pool can close.
      await other?.query('rollback');
      await outcome;
      ownLockTimeout = (await pool.query<{ lock_timeout: string }>('show lock_timeout')).rows[0]?.lock_timeout ?? '';
    } finally {
      await pool.end();
    }
  });

  and('nothing of the second migration should be there', async () => {
    const snapshot = await schemaSnapshot(db());
    expect(snapshot).toContain('held');
    expect(snapshot).not.toContain('added');
    expect(snapshot).not.toContain('more');
    const applied = await db().execute<{ n: number }>(sql`select count(*)::int as n from drizzle.__drizzle_migrations`);
    expect(applied.rows[0]?.n).toBe(1);
  });

  and('the migrate connection should have its own lock timeout again', () => {
    expect(ownLockTimeout).toBe('0');
  });

  then(/^migrating should have failed with "(.*)"$/, (text: string) => {
    expect(failure).toBeInstanceOf(Error);
    const error = failure as Error & { cause?: unknown };
    const messages = [error.message, error.cause instanceof Error ? error.cause.message : ''];
    expect(messages.join('\n')).toContain(text);
  });

  then(/^one should report "(.*)" and the other "(.*)"$/, (first: string, second: string) => {
    expect(concurrent).toHaveLength(2);
    expect(concurrent.some((line) => line.startsWith(second))).toBe(true);
    expect(concurrent.some((line) => line.startsWith(first))).toBe(true);
  });
};

autoBindSteps([loadFeature(featurePath(__dirname, 'rollback.db.feature'))], [steps]);
