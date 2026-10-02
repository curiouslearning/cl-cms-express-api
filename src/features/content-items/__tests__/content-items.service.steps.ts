import { defineFeature, loadFeature } from 'jest-cucumber';
import { featurePath } from '@test/support/test-app';
import { createMockEnginesRepository } from '@/features/engines';
import { createMockLanguagesRepository } from '@/features/languages';
import type { ContentItemsRepository } from '../content-items.repository';
import { createMockContentItemsRepository } from '../content-items.repository.mock';
import { createContentItemsService } from '../content-items.service';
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
});
