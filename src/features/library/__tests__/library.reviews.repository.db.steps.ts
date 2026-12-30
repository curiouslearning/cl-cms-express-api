import { eq } from 'drizzle-orm';
import { autoBindSteps, loadFeature } from 'jest-cucumber';
import { createPostgresUnitOfWork } from '@/shared/data/unit-of-work';
import { resetTestDatabase, testDatabase } from '@test/support/database';
import { featurePath } from '@test/support/test-app';
import { createPostgresReviewsRepository } from '../library.reviews.repository.postgres';
import { libraryAssetsTable } from '../library.schema';
import { CONTRACT_ASSETS, reviewsContract } from './library.reviews.repository.contract';

// The same contract on Postgres (npm run test:db).
autoBindSteps(
  [loadFeature(featurePath(__dirname, 'library.reviews.repository.feature'))],
  [
    reviewsContract(async () => {
      await resetTestDatabase();
      const { db } = testDatabase();
      const at = new Date('2026-12-29T08:00:00.000Z');
      await db.insert(libraryAssetsTable).values(
        Object.entries(CONTRACT_ASSETS).flatMap(([languageCode, ids]) =>
          ids.map((id) => ({ id, languageCode, assetType: 'word', key: `${languageCode}.word.${id}`, text: id, contentFingerprint: 'c', createdAt: at, updatedAt: at })),
        ),
      );
      return {
        repository: createPostgresReviewsRepository(db),
        unitOfWork: createPostgresUnitOfWork(db),
        retire: async (id) => {
          await db.update(libraryAssetsTable).set({ retiredAt: at }).where(eq(libraryAssetsTable.id, id));
        },
      };
    }),
  ],
);
