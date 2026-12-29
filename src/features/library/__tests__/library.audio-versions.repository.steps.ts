import { autoBindSteps, loadFeature } from 'jest-cucumber';
import { createMockUnitOfWork } from '@/shared/data/unit-of-work';
import { featurePath } from '@test/support/test-app';
import { createMockAudioVersionsRepository } from '../library.audio-versions.repository.mock';
import { audioVersionsContract } from './library.audio-versions.repository.contract';

// The audio version contract on the in-memory repository (default suite).
autoBindSteps(
  [loadFeature(featurePath(__dirname, 'library.audio-versions.repository.feature'))],
  [audioVersionsContract(() => Promise.resolve({ repo: createMockAudioVersionsRepository(), unitOfWork: createMockUnitOfWork() }))],
);
