import { autoBindSteps, loadFeature } from 'jest-cucumber';
import { createMockUnitOfWork } from '@/shared/data/unit-of-work';
import { featurePath } from '@test/support/test-app';
import { createMockMediaDraftsRepository } from '../library.media-drafts.repository.mock';
import { mediaDraftsContract } from './library.media-drafts.repository.contract';

// The media draft contract on the in-memory repository (default suite).
autoBindSteps(
  [loadFeature(featurePath(__dirname, 'library.media-drafts.repository.feature'))],
  [mediaDraftsContract(() => Promise.resolve({ repo: createMockMediaDraftsRepository(), unitOfWork: createMockUnitOfWork() }))],
);
