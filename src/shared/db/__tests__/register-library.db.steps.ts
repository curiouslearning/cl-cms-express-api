import { sql } from 'drizzle-orm';
import { autoBindSteps, loadFeature, type StepDefinitions } from 'jest-cucumber';
import { createScratchDatabase, TEST_CONNECT_TIMEOUT_MS, type ScratchDatabase } from '@test/support/database';
import { featurePath } from '@test/support/test-app';
import { createPostgresRegistryWriter } from '@/features/library';
import { phonicsFixtures, seedPhonics } from '@/features/phonics';
import { graphemeAudioFingerprint, legacyFileFingerprint } from '@/shared/data/fingerprint';
import { runDbCommand } from '../cli';
import { createDatabase, type DatabaseHandle } from '../client';
import { markDeployment } from '../deployment';
import { exitCodeOf } from '../exit-codes';
import { runMigrations } from '../migrate';
import { rollbackMigrations } from '../rollback';

jest.setTimeout(120_000);
const DROP_TIMEOUT_MS = 120_000;

const AT = '2026-01-02T03:04:05.000Z';
const ASSET_TABLES = [
  ['graphemes', 'grapheme'],
  ['phonemes', 'phoneme'],
  ['words', 'word'],
  ['syllables', 'syllable'],
  ['sentences', 'sentence'],
] as const;

const steps: StepDefinitions = ({ given, when, then }) => {
  let scratch: ScratchDatabase | undefined;
  let handle: DatabaseHandle | undefined;
  let report = '';
  let failure: string | undefined;
  let thrown: unknown;
  let before = '';
  let rememberedRow = '';
  let enRegistry: string[] = [];
  let remembered = '';

  afterEach(async () => {
    await handle?.close();
    await scratch?.drop();
    handle = undefined;
    scratch = undefined;
  }, DROP_TIMEOUT_MS);

  const db = () => {
    if (!handle) throw new Error('No database');
    return handle.db;
  };
  const rows = async <T extends Record<string, unknown>>(query: ReturnType<typeof sql>): Promise<T[]> => (await db().execute(query)).rows as T[];
  const count = async (query: ReturnType<typeof sql>): Promise<number> => (await rows<{ n: number }>(query))[0]?.n ?? -1;

  /** Everything the command must leave alone: the phonics and library asset tables, languages and the apps tables, as stored. */
  const appsDump = async (): Promise<string> => {
    const parts: string[] = [];
    for (const table of [
      'graphemes', 'grapheme_sounds', 'phonemes', 'words', 'word_segments', 'languages', 'syllables', 'sentences',
      'apps', 'app_contents', 'app_content_versions', 'app_schema_versions',
    ]) {
      parts.push((await rows<{ row: string }>(sql`select to_jsonb(t)::text as row from ${sql.identifier(table)} t order by 1`)).map((r) => r.row).join('\n'));
    }
    return parts.join('\n--\n');
  };
  const registryDump = async (): Promise<string> =>
    (await rows<{ row: string }>(sql`select to_jsonb(t)::text as row from library_assets t order by id`)).map((r) => r.row).join('\n');

  given('a migrated database whose "en" phonics rows were written by the app and then lost their registry rows', async () => {
    scratch = await createScratchDatabase();
    handle = createDatabase({ url: scratch.url, poolMax: 2, idleMs: 1_000, connectTimeoutMs: TEST_CONNECT_TIMEOUT_MS });
    await runMigrations(db());
    for (const code of ['en', 'es']) {
      await db().execute(
        sql`insert into languages (code, tag_id, display_name, display_name_native, language_in_english_name, description, created_at)
          values (${code}, ${code}, ${code}, ${code}, ${code}, '', ${AT}::timestamptz)`,
      );
    }
    await seedPhonics(db(), createPostgresRegistryWriter(), phonicsFixtures());
    enRegistry = (await rows<{ row: string }>(sql`select to_jsonb(t)::text as row from library_assets t where language_code = 'en' order by id`)).map((r) => r.row);
    expect(enRegistry.length).toBeGreaterThan(0);
    await db().execute(sql`delete from library_assets`);
  });

  given('hand-made "es" rows with no registry row: graphemes, phonemes, words, a syllable, a sentence, and an app with a content using them', async () => {
    const at = sql`${AT}::timestamptz`;
    await db().execute(sql`insert into phonemes (id, language_code, label, ipa, created_at, updated_at) values
      ('es-p1', 'es', 'a', null, ${at}, ${at}), ('es-p2', 'es', 'sh', 'ʃ', ${at}, ${at})`);
    await db().execute(sql`insert into graphemes (id, language_code, text, notes, image_key, image_type, image_fingerprint, created_at, updated_at) values
      ('es-g1', 'es', 'a', '', null, null, null, ${at}, ${at}), ('es-g2', 'es', 'sh', 'digraph', null, null, null, ${at}, ${at})`);
    // g2's sound has a stored file from before fingerprints existed (key set, fingerprint null).
    await db().execute(sql`insert into grapheme_sounds (id, grapheme_id, phoneme_id, audio_key, audio_type, audio_fingerprint, sort_order, created_at, updated_at) values
      ('es-s1', 'es-g1', 'es-p1', null, null, null, 0, ${at}, ${at}),
      ('es-s2', 'es-g2', 'es-p2', 'graphemes/es-g2/audio.mp3', 'audio/mpeg', null, 0, ${at}, ${at})`);
    // "Cat" and "cat" slug to the same key: the older one keeps it, the other gets -2.
    await db().execute(sql`insert into words (id, language_code, text, gloss, tags, audio_key, audio_type, audio_fingerprint, created_at, updated_at) values
      ('es-w1', 'es', 'cat', 'a pet', '["animal"]'::json, null, null, null, ${at}, ${at}),
      ('es-w2', 'es', 'Cat', null, null, 'words/es-w2/audio.mp3', 'audio/mpeg', null, '2026-01-02T03:04:06.000Z'::timestamptz, '2026-01-02T03:04:06.000Z'::timestamptz)`);
    await db().execute(sql`insert into word_segments (word_id, position, sound_id) values ('es-w1', 0, 'es-s1'), ('es-w1', 1, 'es-s2'), ('es-w2', 0, 'es-s1')`);
    await db().execute(sql`insert into syllables (id, language_code, text, created_at, updated_at) values ('es-y1', 'es', 'ca', ${at}, ${at})`);
    await db().execute(sql`insert into sentences (id, language_code, text, gloss, created_at, updated_at) values ('es-t1', 'es', 'The cat.', 'x', ${at}, ${at})`);
    await db().execute(sql`insert into apps (id, name, url, schema, schema_version, created_at, updated_at, created_by)
      values ('app-1', 'Game', 'https://example.test', '{}'::json, '1', ${at}, ${at}, 'a@b.c')`);
    await db().execute(sql`insert into app_contents (id, app_id, name, lang_code, schema_version, data, created_at, updated_at, created_by, updated_by)
      values ('content-1', 'app-1', 'Level 1', 'es', '1', '{"word":"es-w1","grapheme":"es-g2"}'::json, ${at}, ${at}, 'a@b.c', 'a@b.c')`);
    before = await appsDump();
  });

  given(/^the database is marked as "(.*)"$/, async (name: string) => {
    if (name !== '') await markDeployment(db(), name);
  });

  given(/^the schema is rolled back to "(.*)"$/, async (tag: string) => {
    await rollbackMigrations(db(), { target: { to: tag }, allowDataLoss: true });
  });

  given(/^the "es" word "cat" already has a registry row with another text$/, async () => {
    await db().execute(sql`insert into library_assets (id, language_code, asset_type, key, text, content_fingerprint, audio_fingerprint, created_at, updated_at, retired_at)
      values ('es-w1', 'es', 'word', 'es.word.cat', 'other text', 'fp-x', null, ${AT}::timestamptz, ${AT}::timestamptz, null)`);
  });

  given(/^the "es" word "cat" has a retired registry row$/, async () => {
    await db().execute(sql`insert into library_assets (id, language_code, asset_type, key, text, content_fingerprint, audio_fingerprint, created_at, updated_at, retired_at)
      values ('es-w1', 'es', 'word', 'es.word.cat', 'cat', 'fp-x', null, ${AT}::timestamptz, ${AT}::timestamptz, ${AT}::timestamptz)`);
    before = await appsDump();
  });

  given(/^the registry cannot take the "es" sentence$/, async () => {
    await db().execute(sql`create function refuse_es_sentence() returns trigger language plpgsql as $$ begin raise exception 'registry refuses es sentence'; end $$`);
    await db().execute(sql`create trigger refuse_es_sentence before insert on library_assets for each row
      when (new.language_code = 'es' and new.asset_type = 'sentence') execute function refuse_es_sentence()`);
  });

  when(/^I run register-library with the arguments "(.*?)"$/, async (line: string) => {
    failure = undefined;
    thrown = undefined;
    try {
      report = await runDbCommand('register-library', {
        source: { DATABASE_URL: scratch?.url },
        args: line.split(' ').filter((word) => word !== ''),
      });
    } catch (error: unknown) {
      thrown = error;
      failure = error instanceof Error ? error.message : String(error);
    }
  });

  when(/^the registry can take the "es" sentence again$/, async () => {
    await db().execute(sql`drop trigger refuse_es_sentence on library_assets`);
  });

  when(/^I remember the registry row of the "es" word "cat"$/, async () => {
    rememberedRow = (await rows<{ row: string }>(sql`select to_jsonb(t)::text as row from library_assets t where id = 'es-w1'`))[0]?.row ?? '';
    expect(rememberedRow).not.toBe('');
  });

  when('I remember the registry', async () => {
    remembered = await registryDump();
  });

  then('it should not have failed', () => {
    expect(failure).toBeUndefined();
  });

  then(/^it should fail with exit code (\d+) naming "(.*)"$/, (code: string, text: string) => {
    expect(exitCodeOf(thrown)).toBe(Number(code));
    expect(failure).toContain(text);
  });

  then('that registry row should be as remembered', async () => {
    expect((await rows<{ row: string }>(sql`select to_jsonb(t)::text as row from library_assets t where id = 'es-w1'`))[0]?.row).toBe(rememberedRow);
  });

  then(/^the failure should name "(.*)" and show no SQL$/, (text: string) => {
    expect(failure).toContain(text);
    expect(failure).not.toMatch(/Failed query|insert into|params:/i);
  });

  then(/^the report should mention "(.*)"$/, (text: string) => {
    expect(report).toContain(text);
  });

  then(/^the registry should hold (\d+) rows$/, async (n: string) => {
    expect(await count(sql`select count(*)::int as n from library_assets`)).toBe(Number(n));
  });

  then(/^the registry should hold (\d+) rows of "(.*)"$/, async (n: string, language: string) => {
    expect(await count(sql`select count(*)::int as n from library_assets where language_code = ${language}`)).toBe(Number(n));
  });

  then(/^the registry should hold only "(.*)" rows$/, async (language: string) => {
    expect(await count(sql`select count(*)::int as n from library_assets where language_code <> ${language}`)).toBe(0);
    expect(await count(sql`select count(*)::int as n from library_assets where language_code = ${language}`)).toBeGreaterThan(0);
  });

  then('the registry should be as remembered', async () => {
    expect(await registryDump()).toBe(remembered);
  });

  then('every table but the registry should be unchanged', async () => {
    expect(await appsDump()).toBe(before);
  });

  then('every asset row should have exactly one live registry row', async () => {
    for (const [table, type] of ASSET_TABLES) {
      const assets = await rows<{ id: string; language_code: string }>(sql`select id, language_code from ${sql.identifier(table)} order by id`);
      const registry = await rows<{ id: string; language_code: string }>(
        sql`select id, language_code from library_assets where asset_type = ${type} and retired_at is null order by id`,
      );
      expect({ table, rows: registry }).toEqual({ table, rows: assets });
    }
  });

  then(/^the "en" registry rows should equal the ones the app wrote$/, async () => {
    const now = (await rows<{ row: string }>(sql`select to_jsonb(t)::text as row from library_assets t where language_code = 'en' order by id`)).map((r) => r.row);
    // Same id, key, text, both fingerprints and timestamps: the catch-up computes exactly what the app wrote.
    expect(now).toEqual(enRegistry);
  });

  then(/^the "es" word keys should be "(.*)" and "(.*)"$/, async (first: string, second: string) => {
    const keys = await rows<{ id: string; key: string }>(sql`select id, key from library_assets where asset_type = 'word' and language_code = 'es' order by id`);
    expect(keys).toEqual([
      { id: 'es-w1', key: first },
      { id: 'es-w2', key: second },
    ]);
  });

  then(/^the "es" grapheme with a legacy audio file should carry the legacy fingerprint$/, async () => {
    const [row] = await rows<{ audio_fingerprint: string | null; key: string }>(sql`select audio_fingerprint, key from library_assets where id = 'es-g2'`);
    expect(row?.key).toBe('es.grapheme.sh');
    expect(row?.audio_fingerprint).toBe(graphemeAudioFingerprint([legacyFileFingerprint('graphemes/es-g2/audio.mp3', 'audio/mpeg', new Date(AT))]));
  });

  then(/^the "es" word "Cat" with a legacy audio file should carry the legacy fingerprint$/, async () => {
    const [row] = await rows<{ audio_fingerprint: string | null }>(sql`select audio_fingerprint from library_assets where id = 'es-w2'`);
    expect(row?.audio_fingerprint).toBe(legacyFileFingerprint('words/es-w2/audio.mp3', 'audio/mpeg', new Date('2026-01-02T03:04:06.000Z')));
  });

  then(/^the "es" word "cat" row should still have that other text$/, async () => {
    const [row] = await rows<{ text: string; content_fingerprint: string }>(sql`select text, content_fingerprint from library_assets where id = 'es-w1'`);
    expect(row).toEqual({ text: 'other text', content_fingerprint: 'fp-x' });
  });
};

autoBindSteps([loadFeature(featurePath(__dirname, 'register-library.db.feature'))], [steps]);
