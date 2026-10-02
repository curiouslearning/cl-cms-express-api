import { defineFeature, loadFeature } from 'jest-cucumber';
import { featurePath } from '@test/support/test-app';
import { createMockContentItemsRepository } from '@/features/content-items';
import { createMockEnginesRepository } from '@/features/engines';
import { createMockLanguagesRepository } from '@/features/languages';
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
});
