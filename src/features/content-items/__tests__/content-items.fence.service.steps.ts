import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { autoBindSteps, loadFeature, type StepDefinitions } from 'jest-cucumber';
import { featurePath } from '@test/support/test-app';
import { createMockEnginesRepository, type EnginesRepository } from '@/features/engines';
import { createMockLanguagesRepository } from '@/features/languages';
import { assertContentKey } from '@/features/v2-format';
import { createMemoryObjectStore, type ObjectStore } from '@/shared/storage/object-store';
import { createMockPendingPackDeletionsRepository } from '../content-items.pending.repository.mock';
import { fixtureZip, solidPng } from '../content-items.blobs';
import type { UploadClaimsRepository } from '../content-items.claims.repository';
import { createMockUploadClaimsRepository } from '../content-items.claims.repository.mock';
import type { ContentItemRecord, ContentItemsRepository } from '../content-items.repository';
import { createMockContentItemsRepository } from '../content-items.repository.mock';
import { createContentItemsService } from '../content-items.service';
import { createSemaphore } from '../content-items.packs';
import { createUploadService, type UploadClaim, type UploadService } from '../content-items.uploads';
import type { UploadFields } from '../content-items.validation';

const EDITOR = { id: 'c2000000-0000-4000-8000-000000000001', email: 'editor@curiouslearning.org', role: 'user', credential: 'session' } as const;

const steps: StepDefinitions = ({ given, when, then }) => {
  let scratch: string;
  let uploads: UploadService;
  let repository: ContentItemsRepository;
  let engines: EnginesRepository;
  let objects: ObjectStore;
  let claims: UploadClaimsRepository;
  let claim: UploadClaim;
  /** Fence checks allowed before the claim reads as taken over. */
  let holdsAllowed: number;
  let holdsCalls: number;
  let written: string[];
  let refused: unknown;

  beforeEach(() => {
    scratch = mkdtempSync(path.join(tmpdir(), 'cl-fence-'));
  });

  afterEach(() => {
    rmSync(scratch, { recursive: true, force: true });
  });

  const fileFor = (kind: ContentItemRecord['kind']) => {
    const zip = fixtureZip({ kind, engineSlug: 'x', bookSlug: 'b', langCode: 'fr', version: 9 } as ContentItemRecord);
    const file = path.join(scratch, `${kind}-${String(Date.now())}.zip`);
    writeFileSync(file, zip);
    return { field: 'file', path: file, size: zip.byteLength, originalName: 'x.zip', mimeType: 'application/zip', head: zip.slice(0, 8) };
  };

  /** Language packs need an icon (spec 029 T008). */
  const iconFor = () => {
    const png = solidPng('fence');
    const file = path.join(scratch, `icon-${String(Date.now())}.png`);
    writeFileSync(file, png);
    return { field: 'icon', path: file, size: png.byteLength, originalName: 'icon.png', mimeType: 'image/png', head: png.slice(0, 8) };
  };

  const run = async (fields: UploadFields): Promise<void> => {
    refused = undefined;
    try {
      await uploads.upload(
        fields,
        { file: fileFor(fields.kind), ...(fields.kind === 'lang' ? { icon: iconFor() } : {}) },
        EDITOR,
        claim,
      );
    } catch (error: unknown) {
      refused = error;
    }
  };

  given('an upload service with a claims store that can be taken over', () => {
    holdsAllowed = Number.POSITIVE_INFINITY;
    failWrites = false;
    holdsCalls = 0;
    written = [];
    repository = createMockContentItemsRepository();
    engines = createMockEnginesRepository();
    const base = createMockUploadClaimsRepository();
    claims = {
      ...base,
      holds: async (key, owner) => {
        holdsCalls += 1;
        return holdsCalls > holdsAllowed ? false : base.holds(key, owner);
      },
    };
    const store = createMemoryObjectStore();
    objects = {
      ...store,
      putFile: async (key, file, type) => {
        if (failWrites) throw new Error('disk full');
        written.push(key);
        return store.putFile(key, file, type);
      },
    };
    const items = createContentItemsService({
      repository,
      engines,
      languages: createMockLanguagesRepository(),
      packReferences: () => Promise.resolve({ liveRevision: null, live: new Set<string>(), recent: new Set<string>(), publishRunning: false }),
      pendingDeletions: createMockPendingPackDeletionsRepository(),
    });
    uploads = createUploadService({
      repository,
      objects,
      claims,
      engines,
      languageExists: () => Promise.resolve(true),
      contentObjects: createMemoryObjectStore({}, { assertKey: assertContentKey }),
      logger: { info: () => undefined, warn: () => undefined, debug: () => undefined },
      extractionTurns: createSemaphore(2),
      present: items.present,
    });
  });

  given(/^"(.*)" has begun an upload with the key "(.*)"$/, async (email: string, key: string) => {
    claim = await uploads.begin(key, email);
    expect(claim.result.status).toBe('claimed');
  });

  given(/^the claim will be taken over at fence check (\d+)$/, (check: string) => {
    holdsAllowed = Number(check) - 1;
  });

  when(/^the (engine|core) upload for "(.*)" "(.*)" renames it to "(.*)"$/, async (kind: string, engine: string, book: string, title: string) => {
    await run(
      kind === 'engine'
        ? { kind: 'engine', engineSlug: engine, versionNotes: '', title }
        : { kind: 'core', engineSlug: engine, bookSlug: book, bookTitle: title, versionNotes: '' },
    );
  });

  when(/^the language pack upload for "(.*)" "(.*)" runs$/, async (engine: string, lang: string) => {
    await run({ kind: 'lang', engineSlug: engine, langCode: lang, versionNotes: '' });
  });

  then('no file should have been written', () => {
    expect(written).toEqual([]);
  });

  then('the files it wrote should have been removed', async () => {
    expect(written.length).toBeGreaterThan(0);
    for (const key of written) expect(await objects.exists(key)).toBe(false);
  });

  then(/^there should still be (\d+) "(.*)" "(.*)" language packs$/, async (count: string, engine: string, lang: string) => {
    expect(await repository.findAll({ kind: 'lang', engineSlug: engine, langCode: lang })).toHaveLength(Number(count));
  });

  // The claims mock on its own: a former owner's completion must not mark the key done.
  let store: UploadClaimsRepository;
  let completed: boolean | undefined;

  given(/^a claims store where "(.*)" claimed "(.*)" at "(.*)"$/, async (owner: string, key: string, iso: string) => {
    store = createMockUploadClaimsRepository();
    expect((await store.claim(key, owner, new Date(iso))).status).toBe('claimed');
  });

  given(/^"(.*)" took "(.*)" over at "(.*)"$/, async (owner: string, key: string, iso: string) => {
    expect((await store.claim(key, owner, new Date(iso))).status).toBe('claimed');
  });

  when(/^"(.*)" completes "(.*)"$/, async (owner: string, key: string) => {
    completed = await store.complete(key, owner, 'c0000000-0000-4000-8000-0000000000aa', 'lang|ftm||fr');
  });

  then('the completion should be refused', () => {
    expect(completed).toBe(false);
  });

  then(/^"(.*)" should still hold "(.*)"$/, async (owner: string, key: string) => {
    expect(await store.holds(key, owner)).toBe(true);
  });

  let failWrites = false;

  given('the object store fails to write', () => {
    failWrites = true;
  });

  when(/^the first engine upload for "(.*)" runs$/, async (engine: string) => {
    await run({ kind: 'engine', engineSlug: engine, versionNotes: '', title: 'New Engine', urlTemplate: 'https://x.org/?l={lang}' });
  });

  then('the upload should have failed', () => {
    expect(refused).toBeInstanceOf(Error);
  });

  then(/^the engine "(.*)" should still be uninitialized$/, async (engine: string) => {
    expect(await engines.findBySlug(engine)).toBeUndefined();
  });

  then('the upload should be refused because its claim was taken over', () => {
    expect((refused as Error | undefined)?.name).toBe('ConflictError');
    expect((refused as Error).message).toContain('taken over');
  });

  then(/^the (engine|core) title of "(.*)" "(.*)" should still be "(.*)"$/, async (kind: string, engine: string, book: string, title: string) => {
    const current =
      kind === 'engine'
        ? (await engines.findBySlug(engine))?.title
        : (await engines.findCores(engine)).find((c) => c.slug === book)?.title;
    expect(current).toBe(title);
  });

};

autoBindSteps([loadFeature(featurePath(__dirname, 'content-items.fence.service.feature'))], [steps]);
