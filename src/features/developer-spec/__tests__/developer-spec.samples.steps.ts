import { createHash } from 'node:crypto';
import { existsSync, mkdirSync, readdirSync, readFileSync, statSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { autoBindSteps, loadFeature, type StepDefinitions } from 'jest-cucumber';
import { isDeepStrictEqual } from 'node:util';
import { backfillPacks } from '@/features/content-items';
import { createV2Validator, type PackManifest, type V2LanguageFile, type V2Validator } from '@/features/v2-format';
import { as, createTestContext, featurePath } from '@test/support/test-app';

/** Where the samples live, at their bucket paths (issue #87). */
export const SAMPLES_DIR = 'docs/game-developer-spec/parent-app-samples';

/** The committed sample set, at bucket paths (the feature's Examples). */
const SAMPLE_PATHS = [
  'static/v2/index.json',
  'static/v2/languages/en.json',
  'static/packs/c0000000-0000-4000-8000-000000000007/manifest.json',
  'static/packs/c0000000-0000-4000-8000-000000000008/manifest.json',
  'static/packs/c0000000-0000-4000-8000-000000000009/manifest.json',
  'static/packs/c0000000-0000-4000-8000-000000000008/files/content/the-cat/book.json',
] as const;

/**
 * Whether this run rewrites the samples instead of comparing them (after an intended change; review the diff). An
 * update run never counts as a check: CI refuses it, and it ends with a failure (QA T008).
 */
export const updateMode = (env: NodeJS.ProcessEnv): boolean => {
  if (env['UPDATE_PARENT_APP_SAMPLES'] !== '1') return false;
  if (env['CI'] !== undefined && env['CI'] !== '') {
    throw new Error('UPDATE_PARENT_APP_SAMPLES is refused when CI is set: CI must compare the samples, not rewrite them.');
  }
  return true;
};

/** The end of an update run: always a failure, so a rewrite is never mistaken for a passing check. */
export const finishUpdate = (updated: boolean): void => {
  if (updated) throw new Error('The samples were rewritten. Review the diff, then run again without UPDATE_PARENT_APP_SAMPLES to check them.');
};

const UPDATE = updateMode(process.env);
afterAll(() => {
  finishUpdate(UPDATE);
});

const samplePath = (bucketPath: string): string => path.join(SAMPLES_DIR, bucketPath);

/** A v2 JSON file or pack manifest is compared as parsed JSON; a pack file as bytes. */
const isJsonSample = (bucketPath: string): boolean => bucketPath.startsWith('static/v2/') || bucketPath.endsWith('/manifest.json');

/** Pretty-printed for people (the CMS writes compact JSON): two spaces and a final newline. */
const pretty = (bytes: Uint8Array): string => `${JSON.stringify(JSON.parse(Buffer.from(bytes).toString('utf8')), null, 2)}\n`;

/** Null when the sample equals the published bytes, else a message naming the sample. */
export const compareSample = (bucketPath: string, sample: Buffer, published: Uint8Array): string | null => {
  const same = isJsonSample(bucketPath)
    ? isDeepStrictEqual(JSON.parse(sample.toString('utf8')), JSON.parse(Buffer.from(published).toString('utf8')))
    : Buffer.compare(sample, Buffer.from(published)) === 0;
  return same
    ? null
    : `The sample ${bucketPath} differs from what the CMS publishes. If the change is intended, run UPDATE_PARENT_APP_SAMPLES=1 npx jest developer-spec.samples and review the diff.`;
};

/**
 * Shared by every scenario of this file on purpose: it is read-only and deterministic, and rebuilding the app and the
 * packs per scenario would only repeat the same work. The fixtures through the real pipeline, once per file run (the result is deterministic: fixed fixture ZIPs and the
 * tests' fixed publish clock): the pack backfill, then a Publish as an editor. Answers each sample's published bytes.
 */
let published: Promise<Map<string, Uint8Array>> | undefined;
const publishFixtures = (): Promise<Map<string, Uint8Array>> => {
  published ??= (async () => {
    const ctx = createTestContext();
    try {
      await ctx.ready;
      const repos = ctx.repositories;
      const report = await backfillPacks({
        repository: repos.contentItems,
        uploads: repos.objects,
        content: repos.contentObjects,
        limits: { maxFiles: 2000, maxBytes: 300 * 1024 * 1024 },
        dryRun: false,
      });
      const failed = report.items.filter((item) => item.outcome !== 'done');
      if (failed.length > 0) throw new Error(`The pack backfill did not complete: ${JSON.stringify(failed)}`);
      const response = await as(ctx.server, 'editor').post('/api/revisions');
      if (response.status !== 201) throw new Error(`The publish answered ${String(response.status)}: ${JSON.stringify(response.body)}`);
      const files = new Map<string, Uint8Array>();
      for (const bucketPath of SAMPLE_PATHS) {
        const object = await repos.contentObjects.get(bucketPath);
        if (!object) throw new Error(`The publish left no ${bucketPath} in the content store`);
        files.set(bucketPath, object.bytes);
      }
      return files;
    } finally {
      await ctx.dispose();
    }
  })();
  return published;
};

const readJson = (bucketPath: string): unknown => JSON.parse(readFileSync(samplePath(bucketPath), 'utf8'));

/** Files an operating system drops into folders (Finder, Explorer); never samples. */
const OS_CLUTTER = new Set(['.DS_Store', 'Thumbs.db']);

/** Every file under a folder, as paths relative to it with `/` separators. */
const filesUnder = (folder: string, prefix = ''): string[] =>
  readdirSync(path.join(folder, prefix)).flatMap((name) => {
    const relative = prefix === '' ? name : `${prefix}/${name}`;
    if (OS_CLUTTER.has(name)) return [];
    return statSync(path.join(folder, relative)).isDirectory() ? filesUnder(folder, relative) : [relative];
  });

const steps: StepDefinitions = ({ given, when, then }) => {
  let files: Map<string, Uint8Array>;
  let validator: V2Validator | undefined;
  let comparison: string | null = null;

  given('the fixtures are published through the pack backfill and the publish API', async () => {
    files = await publishFixtures();
  });

  then(/^the sample "(.*)" should equal the content store's file$/, (bucketPath: string) => {
    const bytes = files.get(bucketPath);
    if (bytes === undefined) throw new Error(`${bucketPath} is not a sample path`);
    const file = samplePath(bucketPath);
    if (UPDATE) {
      mkdirSync(path.dirname(file), { recursive: true });
      writeFileSync(file, isJsonSample(bucketPath) ? pretty(bytes) : bytes);
    }
    if (!existsSync(file)) throw new Error(`The sample ${bucketPath} is missing from ${SAMPLES_DIR}`);
    expect(compareSample(bucketPath, readFileSync(file), bytes)).toBeNull();
  });

  then('the samples folder should hold exactly the 6 files above', () => {
    expect(filesUnder(SAMPLES_DIR).sort()).toEqual([...SAMPLE_PATHS].sort());
  });

  then(/^the sample "(.*)" should pass the v2 "(index|languageFile|packManifest)" check$/, (bucketPath: string, kind: string) => {
    validator ??= createV2Validator();
    const check = validator[kind as keyof V2Validator](readJson(bucketPath));
    expect(check.valid ? [] : check.issues).toEqual([]);
  });

  then(
    /^the sample pack file "(.*)" of pack "(.*)" should have the size, MD5 and SHA-256 of its manifest entry$/,
    (file: string, packId: string) => {
      const manifest = (readJson(`static/packs/${packId}/manifest.json`) as PackManifest);
      const bytes = readFileSync(samplePath(`static/packs/${packId}/files/${file}`));
      const entry = manifest.files.find((candidate) => candidate.path === file);
      expect(entry).toEqual({
        path: file,
        size: bytes.byteLength,
        md5: createHash('md5').update(bytes).digest('hex'),
        sha256: createHash('sha256').update(bytes).digest('hex'),
      });
    },
  );

  then(
    /^each pack of the app "(.*)" in the sample language file should have the id and size of its sample manifest's itemId and totalBytes$/,
    (appId: string) => {
      const app = (readJson('static/v2/languages/en.json') as V2LanguageFile).apps.find((candidate) => candidate.id === appId);
      if (!app) throw new Error(`The sample language file has no app ${appId}`);
      expect(app.packs.map((pack) => pack.kind)).toEqual(['engine', 'core', 'lang']);
      for (const pack of app.packs) {
        const manifest = (readJson(`static/packs/${pack.id}/manifest.json`) as PackManifest);
        expect({ id: pack.id, size: pack.size }).toEqual({ id: manifest.itemId, size: manifest.totalBytes });
        expect(manifest.totalBytes).toBe(manifest.files.reduce((sum, entry) => sum + entry.size, 0));
      }
    },
  );

  when(/^the sample "(.*)" is compared with its "(.*)" changed to (\d+)$/, (bucketPath: string, field: string, value: string) => {
    const changed = { ...(readJson(bucketPath) as Record<string, unknown>), [field]: Number(value) };
    const bytes = files.get(bucketPath);
    if (bytes === undefined) throw new Error(`${bucketPath} is not a sample path`);
    comparison = compareSample(bucketPath, Buffer.from(JSON.stringify(changed)), bytes);
  });

  then(/^the comparison should fail naming "(.*)"$/, (bucketPath: string) => {
    expect(comparison).toContain(`The sample ${bucketPath} differs`);
  });

  then(/^an update run should be refused when "CI" is set$/, () => {
    expect(() => updateMode({ UPDATE_PARENT_APP_SAMPLES: '1', CI: 'true' })).toThrow('refused when CI is set');
    expect(updateMode({ UPDATE_PARENT_APP_SAMPLES: '1' })).toBe(true);
    expect(updateMode({})).toBe(false);
  });

  then(/^an update run should end with a failure asking for a run without the variable$/, () => {
    expect(() => {
      finishUpdate(true);
    }).toThrow('run again without UPDATE_PARENT_APP_SAMPLES');
    expect(() => {
      finishUpdate(false);
    }).not.toThrow();
  });

  // The page shows samples as `<!-- sample: <path> -->` followed by a ```json block (FR-005).
  const shownOn = (page: string): Map<string, string> => {
    const blocks = new Map<string, string>();
    for (const match of readFileSync(page, 'utf8').matchAll(/<!-- sample: (\S+) -->\r?\n```json\r?\n([\s\S]*?)\r?\n```/g)) {
      blocks.set(match[1] ?? '', match[2] ?? '');
    }
    return blocks;
  };

  then(/^each "<!-- sample: <path> -->" block of "(.*)" should equal the committed sample at that path$/, (page: string) => {
    const blocks = shownOn(page);
    expect(blocks.size).toBeGreaterThan(0);
    const differing = [...blocks].filter(([bucketPath, text]) => !isDeepStrictEqual(JSON.parse(text), readJson(bucketPath)));
    // Named, so a failure says which block of the page to update.
    expect(differing.map(([bucketPath]) => `${page} shows ${bucketPath} unlike ${samplePath(bucketPath)}`)).toEqual([]);
  });

  // Git Issue #87 review: a pack file's exact bytes, shown as text (only the Markdown is served, not the samples folder).
  then(/^the "<!-- bytes: <path> -->" block of "(.*)" for "(.*)" should be its exact bytes$/, (page: string, bucketPath: string) => {
    const escaped = bucketPath.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    const match = new RegExp(`<!-- bytes: ${escaped} -->\\r?\\n\`\`\`text\\r?\\n([\\s\\S]*?)\\r?\\n\`\`\``).exec(readFileSync(page, 'utf8'));
    expect(match?.[1]).toBe(readFileSync(samplePath(bucketPath), 'utf8'));
  });

  then(/^the page "(.*)" should state the size, MD5 and SHA-256 of "(.*)"$/, (page: string, bucketPath: string) => {
    const bytes = readFileSync(samplePath(bucketPath));
    const text = readFileSync(page, 'utf8');
    expect({
      size: text.includes(`${String(bytes.length)} bytes`),
      md5: text.includes(createHash('md5').update(bytes).digest('hex')),
      sha256: text.includes(createHash('sha256').update(bytes).digest('hex')),
    }).toEqual({ size: true, md5: true, sha256: true });
  });

  then(/^the page should show the samples "(.*)"$/, (list: string) => {
    expect([...shownOn('docs/game-developer-spec/parent-app-contract.md').keys()]).toEqual(list.split(', '));
  });
};

autoBindSteps([loadFeature(featurePath(__dirname, 'developer-spec.samples.feature'))], [steps]);
