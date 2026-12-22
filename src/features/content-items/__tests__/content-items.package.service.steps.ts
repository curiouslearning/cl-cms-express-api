import { existsSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { autoBindSteps, loadFeature, type StepDefinitions } from 'jest-cucumber';
import { featurePath } from '@test/support/test-app';
import { createMockEnginesRepository } from '@/features/engines';
import { createMockLanguagesRepository } from '@/features/languages';
import { assertContentKey } from '@/features/v2-format';
import { createMemoryObjectStore } from '@/shared/storage/object-store';
import { createMockPendingPackDeletionsRepository } from '../content-items.pending.repository.mock';
import { fixtureZip, solidPng } from '../content-items.blobs';
import { createMockUploadClaimsRepository } from '../content-items.claims.repository.mock';
import type { ContentItemRecord } from '../content-items.repository';
import { createMockContentItemsRepository } from '../content-items.repository.mock';
import { createSemaphore } from '../content-items.packs';
import { createContentItemsService } from '../content-items.service';
import type { UploadResult } from '../content-items.types';
import { createUploadService, type UploadService } from '../content-items.uploads';

const EDITOR = { id: 'c2000000-0000-4000-8000-000000000001', email: 'editor@curiouslearning.org', role: 'user', credential: 'session' } as const;

const steps: StepDefinitions = ({ given, when, then }) => {
  let scratch: string;
  let uploads: UploadService;
  let readWhileThere: boolean | undefined;
  let schemaRead: { there: boolean; itemId: string } | undefined;
  let result: UploadResult;

  beforeEach(() => {
    scratch = mkdtempSync(path.join(tmpdir(), 'cl-package-'));
  });

  afterEach(() => {
    rmSync(scratch, { recursive: true, force: true });
  });

  const fileFor = (kind: ContentItemRecord['kind']) => {
    // As the fence scenarios do: the fixture ZIP only needs its kind.
    const zip = fixtureZip({ kind, engineSlug: 'x', bookSlug: 'b', langCode: 'en', version: 9 } as ContentItemRecord);
    const file = path.join(scratch, `${kind}.zip`);
    writeFileSync(file, zip);
    return { field: 'file', path: file, size: zip.byteLength, originalName: 'x.zip', mimeType: 'application/zip', head: zip.slice(0, 8) };
  };

  // Every language pack upload needs its icon since CLT-206 (its spec 029, T008).
  const iconFor = () => {
    const png = solidPng('package');
    const file = path.join(scratch, 'icon.png');
    writeFileSync(file, png);
    return { field: 'icon', path: file, size: png.byteLength, originalName: 'icon.png', mimeType: 'image/png', head: png.slice(0, 8) };
  };

  given('an upload service whose object store moves the uploaded file', () => {
    readWhileThere = undefined;
    schemaRead = undefined;
    const repository = createMockContentItemsRepository();
    const engines = createMockEnginesRepository();
    const store = createMemoryObjectStore();
    const items = createContentItemsService({
      repository,
      engines,
      languages: createMockLanguagesRepository(),
      packReferences: () => Promise.resolve({ liveRevision: null, live: new Set<string>(), recent: new Set<string>(), publishRunning: false }),
      pendingDeletions: createMockPendingPackDeletionsRepository(),
    });
    uploads = createUploadService({
      repository,
      // Like the local store on one filesystem: once stored, the temporary file is gone.
      objects: {
        ...store,
        putFile: async (key, file, type) => {
          const put = await store.putFile(key, file, type);
          rmSync(file);
          return put;
        },
      },
      claims: createMockUploadClaimsRepository(),
      engines,
      languageExists: () => Promise.resolve(true),
      contentObjects: createMemoryObjectStore({}, { assertKey: assertContentKey }),
      logger: { info: () => undefined, warn: () => undefined, debug: () => undefined },
      extractionTurns: createSemaphore(2),
      present: items.present,
      readPackage: ({ zipPath }) => {
        readWhileThere = existsSync(zipPath);
        return Promise.resolve(() => Promise.resolve({ outcome: 'saved', revision: 7 }));
      },
      readSchema: ({ zipPath, itemId }) => {
        schemaRead = { there: existsSync(zipPath), itemId };
        return Promise.resolve(() => Promise.resolve({ outcome: 'proposed', appId: 'app-1' }));
      },
    });
  });

  when(/^an editor uploads an engine ZIP for "(.*)"$/, async (engine: string) => {
    result = await uploads.upload({ kind: 'engine', engineSlug: engine, versionNotes: '' }, { file: fileFor('engine') }, EDITOR);
  });

  when(/^an editor uploads a language pack for "(.*)" in "(.*)"$/, async (engine: string, lang: string) => {
    result = await uploads.upload({ kind: 'lang', engineSlug: engine, langCode: lang, versionNotes: '' }, { file: fileFor('lang'), icon: iconFor() }, EDITOR);
  });

  when(/^an editor uploads a book ZIP for "(.*)" book "(.*)"$/, async (engine: string, book: string) => {
    result = await uploads.upload({ kind: 'core', engineSlug: engine, bookSlug: book, versionNotes: '' }, { file: fileFor('core') }, EDITOR);
  });

  then("the schema file should have been read while the upload was still there, for the new version's id", () => {
    expect(schemaRead).toEqual({ there: true, itemId: result.item.id });
  });

  then(/^the upload's answer should say the schema was "(\w+)" for app "(.*)"$/, (outcome: string, appId: string) => {
    expect(result.schema).toEqual({ outcome, appId });
  });

  then("the upload's answer should say nothing about a schema", () => {
    expect(result.schema).toBeNull();
    expect(schemaRead).toBeUndefined();
  });

  then('the requirements file should have been read while the upload was still there', () => {
    expect(readWhileThere).toBe(true);
  });

  then(/^the upload's answer should say the requirements were "(\w+)" as version (\d+)$/, (outcome: string, revision: string) => {
    expect(result.requirements).toEqual({ outcome, revision: Number(revision) });
  });

  then("the upload's answer should say nothing about requirements", () => {
    expect(result.requirements).toBeNull();
    expect(readWhileThere).toBeUndefined();
  });
};

autoBindSteps([loadFeature(featurePath(__dirname, 'content-items.package.service.feature'))], [steps]);
