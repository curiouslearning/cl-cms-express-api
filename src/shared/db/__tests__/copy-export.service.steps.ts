import { existsSync, mkdirSync, readdirSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { autoBindSteps, loadFeature, type StepDefinitions } from 'jest-cucumber';
import { featurePath } from '@test/support/test-app';
import { checkBundle, readManifest, readTableRows, type BundleManifest } from '../copy/bundle';
import { MOVED_TABLES, createLanguageResolver } from '../copy/copy-plan';
import { exportContent, formatExportReport, type ExportReport } from '../copy/export';
import { createMemoryCopyTables, type Row } from '../copy/tables';
import { exitCodeOf } from '../exit-codes';
import { SOURCE_API_BASE, allKeys, audioVersion, emptyEnvironment, sourceEnvironment, sourceRows, temporaryFolder, withEarlierRecording, type Environment } from './copy-fixtures';

const list = (text: string): string[] => text.split(',').map((item) => item.trim()).filter((item) => item !== '');

const steps: StepDefinitions = ({ given, when, then }) => {
  let source: Environment;
  let folder: { dir: string; remove: () => void };
  let out: string;
  let error: unknown;
  let manifest: BundleManifest | undefined;
  let keysBefore: { uploads: string[]; content: string[] };
  let report: ExportReport | undefined;
  let exportReads: { table: string; snapshot: number | null }[] = [];

  given(/^a source environment with languages (.*)$/, () => {
    source = sourceEnvironment();
    folder = temporaryFolder();
    out = path.join(folder.dir, 'bundle');
    return () => {
      folder.remove();
    };
  });

  given(/^the source also holds an older version of "ac-fr" resolved with the API base "([^"]*)"$/, (base: string) => {
    source = sourceEnvironment({ olderVersionBase: base });
  });

  given(/^the source's version "([^"]*)" also holds the typed link "([^"]*)" at "([^"]*)"$/, async (id: string, url: string, key: string) => {
    const rows: Record<string, Row[]> = {};
    for (const table of MOVED_TABLES) rows[table.name] = await source.tables.read(table.name);
    rows['app_content_versions'] = (rows['app_content_versions'] ?? []).map((row) =>
      row['id'] === id ? { ...row, data: { ...(row['data'] as Record<string, unknown>), [key]: url } } : row,
    );
    source = { ...source, tables: createMemoryCopyTables(rows) };
  });

  given('the source also keeps the recordings of a deleted language "zz"', async () => {
    await source.uploads.putBytes('words/w-zz/audio/one.mp3', new TextEncoder().encode('one'), 'audio/mpeg');
    source = {
      ...source,
      tables: createMemoryCopyTables({
        ...sourceRows(),
        library_audio_versions: [audioVersion('w-fr', 'fr', 'words/w-fr/audio.mp3'), audioVersion('w-zz', 'zz', 'words/w-zz/audio/one.mp3'), audioVersion('w-yy', 'zz', 'words/w-yy/audio/lost.mp3')],
        library_grapheme_audio: [{ fingerprint: 'f', grapheme_id: 'g-zz', language_code: 'zz', sounds: [] }],
      }),
    };
  });

  given(/^the source keeps an earlier recording of "w-fr" whose file "words\/w-fr\/audio\/earlier.mp3" is gone$/, () => {
    source = { ...source, tables: createMemoryCopyTables(withEarlierRecording(sourceRows())) };
  });

  given('an empty source environment', () => {
    source = emptyEnvironment();
  });

  given(/^the source uploads store has lost "(.*)"$/, async (key: string) => {
    await source.uploads.delete(key);
  });

  given(/^the source content store has lost "(.*)"$/, async (key: string) => {
    await source.content.delete(key);
  });

  given('the output folder already holds a file', () => {
    mkdirSync(out, { recursive: true });
    writeFileSync(path.join(out, 'notes.txt'), 'hello');
  });

  const run = async (excludeLanguages: string[], allowMissing: boolean, apiBase: string | null = SOURCE_API_BASE): Promise<void> => {
    error = undefined;
    manifest = undefined;
    report = undefined;
    keysBefore = { uploads: await allKeys(source.uploads), content: await allKeys(source.content) };
    const readsBefore = source.tables.reads.length;
    try {
      report = await exportContent({
        tables: source.tables,
        uploads: source.uploads,
        content: source.content,
        stores: source.stores,
        apiBase: apiBase ?? undefined,
        outDir: out,
        excludeLanguages,
        allowMissing,
        source: { deployment: 'test', head: '0033_ui_texts' },
        now: () => new Date('2026-12-11T09:00:00.000Z'),
      });
      manifest = await readManifest(out);
    } catch (thrown: unknown) {
      error = thrown;
    }
    exportReads = source.tables.reads.slice(readsBefore);
  };

  then('every moved table should have been read once, all in one snapshot', () => {
    const moved = MOVED_TABLES.map((table) => table.name);
    const ofMoved = exportReads.filter((read) => moved.includes(read.table));
    expect(ofMoved.map((read) => read.table).sort()).toEqual([...moved].sort());
    const snapshots = new Set(exportReads.map((read) => read.snapshot));
    expect([...snapshots]).toHaveLength(1);
    expect([...snapshots][0]).not.toBeNull();
  });

  then(/^the export report should say "(.*)"$/, (text: string) => {
    expect(formatExportReport(report as ExportReport).split('\n')).toContain(text);
  });

  then(/^the export report should end with "(.*)"$/, (text: string) => {
    expect(formatExportReport(report as ExportReport).split('\n').at(-1)).toContain(text);
  });

  then(/^the export report should warn about exactly "(.*)"$/, (text: string) => {
    const warnings = formatExportReport(report as ExportReport)
      .split('\n')
      .filter((line) => line.startsWith('warning: '));
    expect(warnings).toEqual([`warning: typed link under the source's API base, copied unchanged: ${text}`]);
  });

  then('the manifest should record the source stores', () => {
    expect(manifest?.source.stores).toEqual(source.stores);
  });

  when('I export the source', () => run([], false));
  when(/^I export the source with the API base "(.*)"$/, (base: string) => run([], false, base));
  when('I export the source without an API base', () => run([], false, null));

  then(/^the manifest should record the source API base "(.*)"$/, (base: string) => {
    expect(manifest?.source.apiBase).toBe(base);
  });
  when(/^I export the source excluding "(.*)"$/, (codes: string) => run(list(codes), false));
  when('I export the source allowing missing files', () => run([], true));

  then('the export should succeed', () => {
    expect(error).toBeUndefined();
    expect(manifest).toBeDefined();
  });

  then(/^the export should fail with exit code (\d+) naming "(.*)"$/, (code: string, text: string) => {
    expect(error).toBeInstanceOf(Error);
    expect(exitCodeOf(error)).toBe(Number(code));
    const { message, details } = error as Error & { details?: string };
    expect(`${message}\n${details ?? ''}`).toContain(text);
  });

  then('the bundle should hold a table file for every moved table', () => {
    expect(readdirSync(path.join(out, 'tables')).sort()).toEqual(MOVED_TABLES.map((table) => `${table.name}.json`).sort());
    expect(manifest?.tables.map((table) => table.name)).toEqual(MOVED_TABLES.map((table) => table.name));
  });

  then("every table's row count in the manifest should match the source", () => {
    const rows = sourceRows();
    for (const table of manifest?.tables ?? []) expect(`${table.name} ${String(table.rows)}`).toBe(`${table.name} ${String(rows[table.name]?.length ?? 0)}`);
  });

  then("every table's row count in the manifest should be 0", () => {
    expect(manifest?.tables.every((table) => table.rows === 0)).toBe(true);
  });

  then(/^the bundle should hold the (uploads|content) files "(.*)"$/, (store: string, keys: string) => {
    const held = (manifest?.files ?? []).filter((file) => file.store === store).map((file) => file.key);
    for (const key of list(keys)) expect(held).toContain(key);
  });

  then(/^the bundle should not hold the (uploads|content) file "(.*)"$/, (store: string, key: string) => {
    expect((manifest?.files ?? []).some((file) => file.store === store && file.key === key)).toBe(false);
  });

  then('the bundle should pass its checks', async () => {
    await expect(checkBundle(out)).resolves.toBeDefined();
  });

  then(/^the manifest should record the source deployment "(.*)" at head "(.*)"$/, (deployment: string, head: string) => {
    expect(manifest?.source).toMatchObject({ deployment, head });
    expect(manifest?.createdAt).toBe('2026-12-11T09:00:00.000Z');
  });

  then('the source should be unchanged', async () => {
    expect(await allKeys(source.uploads)).toEqual(keysBefore.uploads);
    expect(await allKeys(source.content)).toEqual(keysBefore.content);
    const rows = sourceRows();
    for (const [table, expected] of Object.entries(rows)) expect(await source.tables.read(table)).toEqual(expected);
  });

  then(/^the bundle should hold no table "(.*)"$/, (tables: string) => {
    for (const table of list(tables)) {
      expect(manifest?.tables.some((entry) => entry.name === table)).toBe(false);
      expect(existsSync(path.join(out, 'tables', `${table}.json`))).toBe(false);
    }
  });

  then(/^no row in the bundle should belong to the language "(.*)"$/, async (code: string) => {
    const resolver = createLanguageResolver();
    for (const table of MOVED_TABLES) {
      const rows = await readTableRows(out, table.name);
      resolver.remember(table.name, rows);
      for (const row of rows) expect(`${table.name}: ${resolver.languageOf(table.name, row) ?? '-'}`).not.toBe(`${table.name}: ${code}`);
    }
    // Children whose parent was dropped would resolve to no language: none may be left.
    const segments = await readTableRows(out, 'grapheme_sounds');
    expect(segments.map((row) => row['grapheme_id'])).not.toContain('g-qa');
  });

  then(/^the bundle's "(.*)" table should hold (\d+) rows?$/, async (table: string, count: string) => {
    expect(await readTableRows(out, table)).toHaveLength(Number(count));
  });

  then(/^the manifest should name the excluded languages "(.*)"$/, (codes: string) => {
    expect(manifest?.excludedLanguages).toEqual(list(codes));
  });

  then('the output folder should not exist', () => {
    expect(existsSync(out)).toBe(false);
  });

  then('the output folder should hold no manifest', () => {
    expect(existsSync(path.join(out, 'bundle.json'))).toBe(false);
  });

  then(/^the manifest should list the missing (uploads|content) file "(.*)" of table "(.*)"$/, (store: string, key: string, table: string) => {
    expect(manifest?.missing).toEqual([{ store, key, table }]);
  });
};

autoBindSteps([loadFeature(featurePath(__dirname, 'copy-export.service.feature'))], [steps]);
