import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { autoBindSteps, loadFeature, type StepDefinitions } from 'jest-cucumber';
import { featurePath } from '@test/support/test-app';
import { createMockEnginesRepository, type EnginesRepository } from '@/features/engines';
import { createMockLanguagesRepository } from '@/features/languages';
import { createMemoryObjectStore, type ObjectStore } from '@/shared/storage/object-store';
import { fixtureZip } from '../content-items.blobs';
import type { UploadClaimsRepository } from '../content-items.claims.repository';
import { createMockUploadClaimsRepository } from '../content-items.claims.repository.mock';
import type { ContentItemRecord, ContentItemsRepository } from '../content-items.repository';
import { createMockContentItemsRepository } from '../content-items.repository.mock';
import { createContentItemsService } from '../content-items.service';
import { createUploadService, type UploadClaim, type UploadService } from '../content-items.uploads';
import type { UploadFields } from '../content-items.validation';

const EDITOR = { email: 'editor@curiouslearning.org', role: 'user', credential: 'session' } as const;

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

  const run = async (fields: UploadFields): Promise<void> => {
    refused = undefined;
    try {
      await uploads.upload(fields, { file: fileFor(fields.kind) }, EDITOR, claim);
    } catch (error: unknown) {
      refused = error;
    }
  };

  given('an upload service with a claims store that can be taken over', () => {
    holdsAllowed = Number.POSITIVE_INFINITY;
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
        written.push(key);
        return store.putFile(key, file, type);
      },
    };
    const items = createContentItemsService({
      repository,
      engines,
      languages: createMockLanguagesRepository(),
      listPinnedVersions: () => Promise.resolve(new Set()),
    });
    uploads = createUploadService({
      repository,
      objects,
      claims,
      engines,
      languageExists: () => Promise.resolve(true),
      onContentChange: () => Promise.resolve(),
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
