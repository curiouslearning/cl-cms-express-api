import { autoBindSteps, loadFeature } from 'jest-cucumber';
import { createPostgresUnitOfWork } from '@/shared/data/unit-of-work';
import { resetTestDatabase, testDatabase } from '@test/support/database';
import { featurePath } from '@test/support/test-app';
import { createPostgresAudioVersionsRepository } from '../library.audio-versions.repository.postgres';
import { audioVersionsContract } from './library.audio-versions.repository.contract';

// The same contract on Postgres (npm run test:db): the write runs in a real transaction.
autoBindSteps(
  [loadFeature(featurePath(__dirname, 'library.audio-versions.repository.feature'))],
  [
    audioVersionsContract(async () => {
      await resetTestDatabase();
      const { db } = testDatabase();
      return { repo: createPostgresAudioVersionsRepository(db), unitOfWork: createPostgresUnitOfWork(db) };
    }),
  ],
);
