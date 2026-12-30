import { eq } from 'drizzle-orm';
import { autoBindSteps, loadFeature, type StepDefinitions } from 'jest-cucumber';
import { createPostgresUnitOfWork } from '@/shared/data/unit-of-work';
import { resetTestDatabase, testDatabase } from '@test/support/database';
import { featurePath } from '@test/support/test-app';
import { createPostgresReviewsRepository } from '../library.reviews.repository.postgres';
import { createReviewsService, type ReviewsService } from '../library.reviews.service';
import { libraryAssetsTable } from '../library.schema';

const AT = new Date('2026-12-30T08:00:00.000Z');

const steps: StepDefinitions = ({ given, when, then }) => {
  let service: ReviewsService;
  let poolSize: number;

  given(/^an app with a pool of (\d+) connections and the word "([^"]*)"$/, async (size: string, id: string) => {
    await resetTestDatabase();
    const { db } = testDatabase();
    // The test database's own pool (test/support/database.ts).
    poolSize = Number(size);
    await db.insert(libraryAssetsTable).values({ id, languageCode: 'en', assetType: 'word', key: `en.word.${id}`, text: id, contentFingerprint: 'c', createdAt: AT, updatedAt: AT });
    const find = async (assetId: string) => (await db.select().from(libraryAssetsTable).where(eq(libraryAssetsTable.id, assetId)))[0];
    service = createReviewsService({
      repository: createPostgresReviewsRepository(db),
      findAsset: find,
      contentMarker: async (assetId) => (await find(assetId))?.contentFingerprint ?? null,
      findAudioVersion: () => Promise.resolve(undefined),
    });
  });

  when(/^(\d+) reviews of "([^"]*)" are prepared, and each is stored in a unit of its own, at the same time$/, async (count: string, assetId: string) => {
    const unitOfWork = createPostgresUnitOfWork(testDatabase().db);
    let open = 0;
    let release = (): void => undefined;
    // Every connection of the pool is held by a unit before the first review is stored.
    const poolIsFull = new Promise<void>((resolve) => {
      release = resolve;
    });
    await Promise.all(
      Array.from({ length: Number(count) }, async () => {
        const prepared = await service.prepare({ assetId }, { state: 'nativeReviewed' }, { email: 'ed@example.org', credential: 'session' });
        await unitOfWork.run(async (unit) => {
          open += 1;
          if (open === poolSize) release();
          await poolIsFull;
          await service.store(prepared, unit);
        });
      }),
    );
  });

  then(/^"([^"]*)" should have (\d+) entries$/, async (assetId: string, count: string) => {
    expect((await service.list(assetId, { limit: 200, offset: 0 }, true)).total).toBe(Number(count));
  });
};

autoBindSteps([loadFeature(featurePath(__dirname, 'library.reviews.unit.db.feature'))], [steps]);
