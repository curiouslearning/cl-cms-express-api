import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { unzipSync } from 'fflate';
import { defineFeature, loadFeature } from 'jest-cucumber';
import { createMemoryObjectStore, type ObjectSeed } from '@/shared/storage/object-store';
import { featurePath } from '@test/support/test-app';
import { createMockEnginesRepository } from '@/features/engines';
import { createMockLanguagesRepository } from '@/features/languages';
import { assertContentKey } from '@/features/v2-format';
import { createMockPendingPackDeletionsRepository } from '../content-items.pending.repository.mock';
import type { ContentItemsRepository } from '../content-items.repository';
import { contentItemBlobs, fixtureZip, solidPng } from '../content-items.blobs';
import { createMockUploadClaimsRepository } from '../content-items.claims.repository.mock';
import { contentItemsFixtures } from '../content-items.fixtures';
import { createMockContentItemsRepository } from '../content-items.repository.mock';
import { createContentItemsService } from '../content-items.service';
import { createSemaphore } from '../content-items.packs';
import { createUploadService, type UploadClaim, type UploadService } from '../content-items.uploads';
import type { ContentItemRecord } from '../content-items.repository';
import type { DemotionResult, PromotionResult, SupersededReport } from '../content-items.types';

const feature = loadFeature(featurePath(__dirname, 'content-items.service.feature'));

defineFeature(feature, (test) => {
  let repository: ContentItemsRepository;
  let clock: Date;
  let pinned: Set<string>;
  let promotion: PromotionResult;
  let demotion: DemotionResult;
  let removed: SupersededReport;

  const service = () =>
    createContentItemsService({
      repository,
      engines: createMockEnginesRepository(),
      languages: createMockLanguagesRepository(),
      listPinnedVersions: () => Promise.resolve(pinned),
      packReferences: () => Promise.resolve({ liveRevision: null, live: new Set<string>(), recent: new Set<string>() }),
      pendingDeletions: createMockPendingPackDeletionsRepository(),
      now: () => clock,
    });

  beforeEach(() => {
    repository = createMockContentItemsRepository();
    clock = new Date();
    pinned = new Set();
  });

  test('Promotion stamps who promoted and when, and demotes the previous production version', ({ given, when, then, and }) => {
    given(/^the clock reads "(.*)"$/, (iso: string) => {
      clock = new Date(iso);
    });
    when(/^"(.*)" promotes the item "(.*)"$/, async (by: string, id: string) => {
      promotion = await service().promote(id, by);
    });
    then(
      /^the promoted item should be in production, promoted by "(.*)" at "(.*)"$/,
      (by: string, iso: string) => {
        expect(promotion.item).toMatchObject({ status: 'production', promotedBy: by, promotedAt: iso });
      },
    );
    and(/^the item "(.*)" should be stored as "(.*)" demoted at "(.*)"$/, async (id: string, status: string, iso: string) => {
      const row = await repository.findById(id);
      expect(row?.status).toBe(status);
      expect(row?.demotedAt?.toISOString()).toBe(iso);
      expect(row?.promotedAt).toBeNull();
    });
  });

  test('Cleanup never deletes a manifest-pinned version', ({ given, when, then }) => {
    given(/^manifests pin "(.*)" and "(.*)"$/, (first: string, second: string) => {
      pinned = new Set([first, second]);
    });
    when('I remove superseded development versions', async () => {
      removed = await service().removeSuperseded();
    });
    then('no items should have been removed', async () => {
      expect(removed.items).toHaveLength(0);
      expect(await repository.findAll()).toHaveLength(13);
    });
  });

  test('Demoting a language pack cascades to nothing', ({ when, then }) => {
    when(/^"(.*)" demotes the item "(.*)"$/, async (by: string, id: string) => {
      demotion = await service().demote(id, { dryRun: false, by });
    });
    then('no dependent items should have been demoted', () => {
      expect(demotion.item.status).toBe('development');
      expect(demotion.cascaded).toEqual([]);
    });
  });

  test('Every seeded item has a ZIP and every seeded language pack an icon', ({ when, then, and }) => {
    let blobs: ObjectSeed = {};
    when('I build the seed blobs', () => {
      blobs = contentItemBlobs();
    });
    then('every seeded content item should have a readable ZIP', () => {
      for (const row of contentItemsFixtures()) {
        const zip = blobs[row.storageKey];
        expect(zip?.contentType).toBe('application/zip');
        expect(Object.keys(unzipSync(zip?.bytes ?? new Uint8Array())).length).toBeGreaterThan(0);
      }
    });
    and('every seeded language pack should have a PNG icon', () => {
      const langs = contentItemsFixtures().filter((row) => row.kind === 'lang');
      expect(langs.length).toBeGreaterThan(0);
      for (const row of langs) {
        const icon = row.iconStorageKey ? blobs[row.iconStorageKey] : undefined;
        expect(icon?.contentType).toBe('image/png');
        expect([...(icon?.bytes.slice(0, 4) ?? [])]).toEqual([0x89, 0x50, 0x4e, 0x47]);
      }
    });
  });

  test('An abandoned claim can be taken over after 15 minutes', ({ given, when, then }) => {
    const claims = createMockUploadClaimsRepository();
    let status = '';
    given(/^"(.*)" claimed the idempotency key "(.*)" at "(.*)"$/, async (owner: string, key: string, iso: string) => {
      expect((await claims.claim(key, owner, new Date(iso))).status).toBe('claimed');
    });
    when(/^"second" claims "(.*)" at "(.*)"$/, async (key: string, iso: string) => {
      status = (await claims.claim(key, 'second', new Date(iso))).status;
    });
    then(/^the claim should be "pending"$/, () => {
      expect(status).toBe('pending');
    });
    when(/^"third" claims "(.*)" at "(.*)"$/, async (key: string, iso: string) => {
      status = (await claims.claim(key, 'third', new Date(iso))).status;
    });
    then(/^the claim should be "claimed"$/, () => {
      expect(status).toBe('claimed');
    });
  });

  test('An upload whose claim was taken over is fenced off', ({ given, when, then, and }) => {
    let uploadClock = new Date();
    let uploads: UploadService;
    let uploadRepository: ContentItemsRepository;
    let first: UploadClaim;
    let second: UploadClaim;
    let refused: unknown;
    let storedVersion: number | undefined;
    const scratch = mkdtempSync(path.join(tmpdir(), 'cl-fence-'));
    const zip = fixtureZip({ kind: 'lang', engineSlug: 'ftm', bookSlug: '', langCode: 'fr', version: 9 } as ContentItemRecord);

    const png = solidPng('fence');
    const storeWith = async (claim: UploadClaim) => {
      const file = path.join(scratch, `${claim.owner}.zip`);
      writeFileSync(file, zip);
      // Language packs need an icon (spec 029 T008).
      const icon = path.join(scratch, `${claim.owner}.png`);
      writeFileSync(icon, png);
      return uploads.upload(
        { kind: 'lang', engineSlug: 'ftm', langCode: 'fr', versionNotes: '' },
        {
          file: { field: 'file', path: file, size: zip.byteLength, originalName: 'fr.zip', mimeType: 'application/zip', head: zip.slice(0, 8) },
          icon: { field: 'icon', path: icon, size: png.byteLength, originalName: 'fr.png', mimeType: 'image/png', head: png.slice(0, 8) },
        },
        { email: 'contributor@curiouslearning.org', role: 'contributor', credential: 'session' },
        claim,
      );
    };

    afterAll(() => {
      rmSync(scratch, { recursive: true, force: true });
    });

    given(/^an upload service whose clock reads "(.*)"$/, (iso: string) => {
      uploadClock = new Date(iso);
      uploadRepository = createMockContentItemsRepository();
      const engines = createMockEnginesRepository();
      const items = createContentItemsService({
        repository: uploadRepository,
        engines,
        languages: createMockLanguagesRepository(),
        listPinnedVersions: () => Promise.resolve(new Set()),
        packReferences: () => Promise.resolve({ liveRevision: null, live: new Set<string>(), recent: new Set<string>() }),
        pendingDeletions: createMockPendingPackDeletionsRepository(),
      });
      uploads = createUploadService({
        repository: uploadRepository,
        objects: createMemoryObjectStore(),
        claims: createMockUploadClaimsRepository(),
        engines,
        languageExists: () => Promise.resolve(true),
        contentObjects: createMemoryObjectStore({}, { assertKey: assertContentKey }),
        logger: { info: () => undefined, warn: () => undefined, debug: () => undefined },
        extractionTurns: createSemaphore(2),
        present: items.present,
        now: () => uploadClock,
      });
    });
    and(/^"(.*)" begins an upload with the key "(.*)"$/, async (email: string, key: string) => {
      first = await uploads.begin(key, email);
      expect(first.result.status).toBe('claimed');
    });
    and(/^the clock moves to "(.*)"$/, (iso: string) => {
      uploadClock = new Date(iso);
    });
    and(/^"(.*)" begins another upload with the key "(.*)"$/, async (email: string, key: string) => {
      second = await uploads.begin(key, email);
      expect(second.result.status).toBe('claimed');
    });
    when('the first upload finishes storing a language pack', async () => {
      try {
        await storeWith(first);
      } catch (error: unknown) {
        refused = error;
      }
    });
    then('it should be refused because the claim was taken over', () => {
      expect((refused as Error | undefined)?.name).toBe('ConflictError');
      expect((refused as Error).message).toContain('taken over');
    });
    and('no new language pack version should exist', async () => {
      expect(await uploadRepository.findAll({ engineSlug: 'ftm', langCode: 'fr' })).toHaveLength(2);
    });
    when('the second upload finishes storing a language pack', async () => {
      storedVersion = (await storeWith(second)).item.version;
    });
    then(/^it should be stored as version (\d+)$/, (version: string) => {
      expect(storedVersion).toBe(Number(version));
    });
  });
});
