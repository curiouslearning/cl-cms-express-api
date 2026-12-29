import { writeFileSync } from 'node:fs';
import path from 'node:path';
import { autoBindSteps, loadFeature, type StepDefinitions } from 'jest-cucumber';
import { featurePath } from '@test/support/test-app';
import { tableFilePath } from '../copy/bundle';
import { MOVED_TABLES } from '../copy/copy-plan';
import { exportContent } from '../copy/export';
import { loadContent } from '../copy/load';
import { createMemoryCopyTables, type Row } from '../copy/tables';
import { verifyContent, type VerifyReport } from '../copy/verify';
import { exitCodeOf } from '../exit-codes';
import { SOURCE_API_BASE, TARGET_API_BASE, emptyEnvironment, sourceEnvironment, sourceRows, TARGET_BUCKETS, temporaryFolder, withEarlierRecording, type Environment } from './copy-fixtures';

const steps: StepDefinitions = ({ given, when, then }) => {
  let folder: { dir: string; remove: () => void } | undefined;
  let bundle: string;
  let target: Environment;
  let report: VerifyReport | undefined;
  let error: unknown;

  const prepare = async (missingKey?: string, olderVersionBase?: string, tables?: Environment['tables']): Promise<void> => {
    folder?.remove();
    folder = temporaryFolder();
    bundle = path.join(folder.dir, 'bundle');
    const source = { ...sourceEnvironment(olderVersionBase === undefined ? {} : { olderVersionBase }), ...(tables ? { tables } : {}) };
    if (missingKey !== undefined) await source.uploads.delete(missingKey);
    await exportContent({
      ...source,
      outDir: bundle,
      excludeLanguages: [],
      allowMissing: missingKey !== undefined,
      apiBase: SOURCE_API_BASE,
      source: { deployment: 'test', head: '0033_ui_texts' },
      now: () => new Date('2026-12-11T09:00:00.000Z'),
    });
    target = emptyEnvironment();
    await loadContent({
      bundleDir: bundle,
      target: { ...target, apiBase: TARGET_API_BASE, deployment: null, head: '0033_ui_texts' },
      buckets: TARGET_BUCKETS,
      confirm: () => undefined,
      apply: true,
    });
  };

  given('a target loaded from a bundle of the source', async () => {
    await prepare();
    return () => {
      folder?.remove();
      folder = undefined;
    };
  });

  given('a target loaded from a bundle of a source that also holds an older version of "ac-fr"', () => prepare(undefined, SOURCE_API_BASE));

  given('a target loaded from a bundle of a source that keeps an earlier recording without its file', () =>
    prepare(undefined, undefined, createMemoryCopyTables(withEarlierRecording(sourceRows()))),
  );

  given(/^a target loaded from a bundle exported while "(.*)" was missing$/, (key: string) => prepare(key));

  given(/^the target lost the "(.*)" rows$/, async (lost: string) => {
    const rows: Record<string, Row[]> = {};
    for (const table of MOVED_TABLES) if (table.name !== lost) rows[table.name] = await target.tables.read(table.name);
    target = { ...target, tables: createMemoryCopyTables(rows) };
  });

  given(/^the target's "(.*)" row "(.*)" has its "(.*)" changed to "(.*)"$/, async (changed: string, id: string, column: string, value: string) => {
    const rows: Record<string, Row[]> = {};
    for (const table of MOVED_TABLES) {
      rows[table.name] = (await target.tables.read(table.name)).map((row) => (table.name === changed && row['id'] === id ? { ...row, [column]: value } : row));
    }
    target = { ...target, tables: createMemoryCopyTables(rows) };
  });

  given(/^the target uploads store lost "(.*)"$/, async (key: string) => {
    await target.uploads.delete(key);
  });

  given(/^the target content store holds other bytes at "(.*)"$/, async (key: string) => {
    await target.content.delete(key);
    await target.content.putBytes(key, new TextEncoder().encode('other'), 'image/png');
  });

  given(/^the bundle's "(.*)" table file is changed$/, (table: string) => {
    writeFileSync(tableFilePath(bundle, table), '[]');
  });

  const verify = async (apiBase: string | undefined, settingsApiBase?: string): Promise<void> => {
    report = undefined;
    error = undefined;
    try {
      report = await verifyContent({ bundleDir: bundle, target: { ...target, apiBase, settingsApiBase, deployment: 'prod' } });
    } catch (thrown: unknown) {
      error = thrown;
    }
  };

  when('I verify the target', () => verify(TARGET_API_BASE));
  when(/^I verify the target with the API base "([^"]*)"$/, (base: string) => verify(base));
  when(/^I verify the target with only its settings naming the API base "([^"]*)"$/, (base: string) => verify(undefined, base));
  when('I verify the target without an API base', () => verify(undefined));
  when(/^I verify the target with the API base "([^"]*)" and its settings naming "([^"]*)"$/, (base: string, settings: string) => verify(base, settings));

  then('the verify should find no difference', () => {
    expect(error).toBeUndefined();
    expect(report?.ok).toBe(true);
  });

  then('the verify should find differences', () => {
    expect(error).toBeUndefined();
    expect(report?.ok).toBe(false);
  });

  then(/^the report should say "(.*)"$/, (text: string) => {
    expect(report?.lines).toContain(text);
  });

  then(/^the verify should fail with exit code (\d+) naming "(.*)"$/, (code: string, text: string) => {
    expect(exitCodeOf(error)).toBe(Number(code));
    expect((error as Error).message).toContain(text);
  });
};

autoBindSteps([loadFeature(featurePath(__dirname, 'copy-verify.service.feature'))], [steps]);
