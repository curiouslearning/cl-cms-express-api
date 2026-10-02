import { defineFeature, loadFeature } from 'jest-cucumber';
import { featurePath } from '@test/support/test-app';
import { createMockContentItemsRepository } from '@/features/content-items';
import { createMockEnginesRepository } from '@/features/engines';
import { createMockLanguagesRepository } from '@/features/languages';
import { manifestsFixtures, MANIFEST_IDS } from '../manifests.fixtures';
import type { ManifestRecord, ManifestsRepository } from '../manifests.repository';
import { createMockManifestsRepository } from '../manifests.repository.mock';
import { createManifestsService } from '../manifests.service';
import type { Manifest } from '../manifests.types';

const feature = loadFeature(featurePath(__dirname, 'manifests.service.feature'));

defineFeature(feature, (test) => {
  let clock: Date;
  let nextId: string;
  let created: Manifest;
  let deletions: [string, string | null][];
  let pinned: Set<string>;

  const service = () =>
    createManifestsService({
      repository: createMockManifestsRepository(),
      engines: createMockEnginesRepository(),
      languages: createMockLanguagesRepository(),
      contentItems: createMockContentItemsRepository(),
      onDeleted: (id, fallback) => {
        deletions.push([id, fallback]);
        return Promise.resolve();
      },
      now: () => clock,
      generateId: () => nextId,
    });

  beforeEach(() => {
    clock = new Date();
    nextId = 'a0000000-0000-4000-8000-0000000000ff';
    deletions = [];
  });

  test('Creating a manifest assigns an id and timestamps', ({ given, and, when, then }) => {
    given(/^the clock reads "(.*)"$/, (iso: string) => {
      clock = new Date(iso);
    });
    and(/^the next generated id is "(.*)"$/, (id: string) => {
      nextId = id;
    });
    when(/^"(.*)" creates the other manifest "(.*)"$/, async (by: string, name: string) => {
      created = await service().create(
        { type: 'other', name, langCode: 'ignored', displayName: '', displayNameNative: '', description: '', enabled: true, entries: [] },
        by,
      );
    });
    then(/^the manifest should have id "(.*)"$/, (id: string) => {
      expect(created.id).toBe(id);
      expect(created.langCode).toBeNull();
    });
    and(/^the manifest should have been created and updated at "(.*)" by "(.*)"$/, (iso: string, by: string) => {
      expect(created).toMatchObject({ createdAt: iso, updatedAt: iso, updatedBy: by });
    });
  });

  test('Deleting a manifest hands its users to the protected default', ({ when, then }) => {
    when(/^I delete the manifest "(.*)"$/, async (id: string) => {
      await service().remove(id);
    });
    then(/^the deletion hook should receive "(.*)" with fallback "(.*)"$/, (id: string, fallback: string) => {
      expect(deletions).toEqual([[id, fallback]]);
    });
  });

  test('Pinned versions are reported for cleanup', ({ when, then }) => {
    when('I list pinned versions', async () => {
      pinned = await service().pinnedVersions();
    });
    then(/^the pinned versions should be "(.*)"$/, (key: string) => {
      expect([...pinned]).toEqual([key]);
    });
  });

  test('The all-development manifest can be looked up', ({ when, then }) => {
    let found: string | null = null;
    when('I look up the all-development manifest', async () => {
      found = await service().allDevelopmentId();
    });
    then(/^its id should be "(.*)"$/, (id: string) => {
      expect(found).toBe(id);
    });
  });

  describe('reconciliation', () => {
    let repository: ManifestsRepository;
    let outcome: { changed: boolean; entryCount: number };

    const reconciler = () =>
      createManifestsService({
        repository,
        engines: createMockEnginesRepository(),
        languages: createMockLanguagesRepository(),
        contentItems: createMockContentItemsRepository(),
        now: () => new Date('2026-10-02T08:00:00.000Z'),
        generateId: () => 'a0000000-0000-4000-8000-0000000000dd',
      });

    const protectedManifest = async (): Promise<ManifestRecord> => {
      const found = (await repository.findAll()).find((m) => m.type === 'other' && m.name === 'all-development');
      if (!found) throw new Error('No all-development manifest');
      return found;
    };

    const tileList = (m: ManifestRecord): string =>
      m.entries.map((e) => `${e.engineSlug}/${e.bookSlug}/${e.langCode}`).join(', ');

    const reconcileSteps = (when: (text: string, fn: () => Promise<void>) => void): void => {
      when('the all-development manifest is reconciled', async () => {
        outcome = await reconciler().reconcileAllDevelopment();
      });
    };

    beforeEach(() => {
      repository = createMockManifestsRepository();
    });

    test('Reconciliation lists exactly the tiles with something in development', ({ given, when, then, and }) => {
      given(/^the all-development manifest lists only "(.*)"$/, async (tile: string) => {
        const [engineSlug = '', bookSlug = '', langCode = ''] = tile.split('/');
        const current = await protectedManifest();
        await repository.update(current.id, {
          entries: [{ ...current.entries[0], engineSlug, bookSlug, langCode, channel: 'development', pinnedVersion: null, title: null, userType: null, cacheable: true }],
        });
      });
      reconcileSteps(when);
      then('the reconciliation should report a change', () => {
        expect(outcome.changed).toBe(true);
      });
      and(/^the all-development manifest should list "(.*)"$/, async (list: string) => {
        expect(tileList(await protectedManifest())).toBe(list);
      });
      and(/^it should have been updated by "(.*)"$/, async (by: string) => {
        expect((await protectedManifest()).updatedBy).toBe(by);
      });
    });

    test('Reconciliation creates the protected manifest when it is missing', ({ given, when, then, and }) => {
      given('there is no all-development manifest', () => {
        repository = createMockManifestsRepository(manifestsFixtures().filter((m) => m.id !== MANIFEST_IDS.allDevelopment));
      });
      reconcileSteps(when);
      then(/^the all-development manifest should list "(.*)"$/, async (list: string) => {
        expect(tileList(await protectedManifest())).toBe(list);
      });
      and('it should be protected and enabled', async () => {
        const created = await protectedManifest();
        expect(created.enabled).toBe(true);
        expect(await reconciler().allDevelopmentId()).toBe(created.id);
      });
    });

    test('Reconciliation does not write when nothing changed', ({ when, then }) => {
      reconcileSteps(when);
      then('the reconciliation should report no change', () => {
        expect(outcome.changed).toBe(false);
      });
    });
  });
});
