import { mkdtempSync, readFileSync, rmSync, unlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { autoBindSteps, loadFeature, type StepDefinitions } from 'jest-cucumber';
import { featurePath } from '@test/support/test-app';
import {
  BUNDLE_FORMAT,
  bundleFilePath,
  checkBundle,
  readTableRows,
  tableFilePath,
  writeBundleFile,
  writeManifest,
  writeTableFile,
  type StoreName,
} from '../copy/bundle';
import { tableDigest } from '../copy/digest';
import type { Row } from '../copy/tables';
import { exitCodeOf } from '../exit-codes';
import { SOURCE_STORES } from './copy-fixtures';

const steps: StepDefinitions = ({ given, when, then }) => {
  let dir: string;
  let rows: Row[] = [];
  let error: unknown;
  let refused: boolean;

  given('an empty bundle folder', () => {
    dir = mkdtempSync(path.join(tmpdir(), 'copy-bundle-'));
    error = undefined;
    return () => {
      rmSync(dir, { recursive: true, force: true });
    };
  });

  given(/^the bundle holds (\d+) "(.*)" rows and the uploads file "(.*)"$/, async (count: string, table: string, key: string) => {
    rows = Array.from({ length: Number(count) }, (_, i) => ({ code: `l${String(i)}`, created_at: '2026-12-11T00:00:00.000+00:00', data: { n: i } }));
    const written = await writeTableFile(dir, table, rows);
    const file = await writeBundleFile(dir, 'uploads', key, new TextEncoder().encode('audio'));
    await writeManifest(dir, {
      format: BUNDLE_FORMAT,
      version: 2,
      createdAt: '2026-12-11T00:00:00.000Z',
      source: { deployment: 'test', head: '0033_ui_texts', stores: SOURCE_STORES, apiBase: null },
      excludedLanguages: [],
      tables: [{ name: table, rows: rows.length, sha256: written.sha256, digest: written.digest }],
      files: [{ store: 'uploads', key, bytes: file.bytes, contentType: 'audio/mpeg', sha256: file.sha256 }],
      missing: [],
    });
  });

  given(/^the bundle's "(.*)" table file is changed$/, (table: string) => {
    writeFileSync(tableFilePath(dir, table), '[]');
  });

  given(/^the bundle's uploads file "(.*)" is changed$/, (key: string) => {
    writeFileSync(bundleFilePath(dir, 'uploads', key), 'other');
  });

  given(/^the bundle's uploads file "(.*)" is deleted$/, (key: string) => {
    unlinkSync(bundleFilePath(dir, 'uploads', key));
  });

  given(/^the bundle's manifest says format "(.*)"$/, (format: string) => {
    writeFileSync(path.join(dir, 'bundle.json'), JSON.stringify({ format, version: 1 }));
  });

  const rewriteManifest = (change: (manifest: Record<string, unknown>) => void): void => {
    const file = path.join(dir, 'bundle.json');
    const manifest = JSON.parse(readFileSync(file, 'utf8')) as Record<string, unknown>;
    change(manifest);
    writeFileSync(file, JSON.stringify(manifest));
  };

  given(/^the bundle's manifest says version (\d+)$/, (version: string) => {
    rewriteManifest((manifest) => {
      manifest['version'] = Number(version);
    });
  });

  given(/^the bundle's manifest records another digest for "(.*)"$/, (table: string) => {
    rewriteManifest((manifest) => {
      for (const entry of manifest['tables'] as { name: string; digest: string }[]) if (entry.name === table) entry.digest = '0'.repeat(64);
    });
  });

  const digestOf = (json: string): string => tableDigest(JSON.parse(json) as Row[]);

  then(/^the digest of '(.*)' should equal the digest of '(.*)'$/, (left: string, right: string) => {
    expect(digestOf(left)).toBe(digestOf(right));
  });

  then(/^the digest of '(.*)' should differ from the digest of '(.*)'$/, (left: string, right: string) => {
    expect(digestOf(left)).not.toBe(digestOf(right));
  });

  when('I check the bundle', async () => {
    error = undefined;
    try {
      await checkBundle(dir);
    } catch (thrown: unknown) {
      error = thrown;
    }
  });

  then('the check should pass', () => {
    expect(error).toBeUndefined();
  });

  then(/^the "(.*)" rows should read back unchanged$/, async (table: string) => {
    expect(await readTableRows(dir, table)).toEqual(rows);
  });

  then(/^the check should fail with exit code (\d+) naming "(.*)"$/, (code: string, text: string) => {
    expect(error).toBeInstanceOf(Error);
    expect(exitCodeOf(error)).toBe(Number(code));
    expect((error as Error).message).toContain(text);
  });

  when(/^I ask for the bundle path of the (\w+) key "(.*)"$/, (store: string, key: string) => {
    refused = false;
    try {
      bundleFilePath(dir, store as StoreName, key);
    } catch {
      refused = true;
    }
  });

  then('it should be refused', () => {
    expect(refused).toBe(true);
  });
};

autoBindSteps([loadFeature(featurePath(__dirname, 'copy-bundle.service.feature'))], [steps]);
