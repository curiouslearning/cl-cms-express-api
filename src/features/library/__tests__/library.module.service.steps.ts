import { autoBindSteps, loadFeature, type StepDefinitions } from 'jest-cucumber';
import type { AssetRegistryWriter } from '@/shared/data/asset-registry';
import { createMockUnitOfWork, type UnitHandle } from '@/shared/data/unit-of-work';
import { createMemoryObjectStore } from '@/shared/storage/object-store';
import { createMockPhonicsRepository, phonicsModule } from '@/features/phonics';
import { featurePath } from '@test/support/test-app';
import { libraryModule, type LibraryModule } from '../index';
import { createMockRegistry } from '../library.registry';
import { createMockAudioVersionsRepository } from '../library.audio-versions.repository.mock';
import { createMockMediaDraftsRepository } from '../library.media-drafts.repository.mock';
import { createMockReviewsRepository } from '../library.reviews.repository.mock';

const noTarget = { servedKey: () => Promise.resolve(undefined), servedAudio: () => Promise.resolve([]), write: () => Promise.reject(new Error('no asset')) };
const createPhonicsDraftTargets = () => ({ grapheme: noTarget, word: noTarget });

const steps: StepDefinitions = ({ when, then }) => {
  let library: LibraryModule;
  let phonics: ReturnType<typeof phonicsModule>;
  const references = { usages: () => Promise.resolve([]), targetApps: () => Promise.resolve([]), appExists: () => Promise.resolve(false) };

  when('the library module is built', () => {
    const registry = createMockRegistry();
    library = libraryModule({
      repository: registry.repository,
      languageExists: () => Promise.resolve(true),
      objects: createMemoryObjectStore(),
      references,
      sources: [],
      unitOfWork: createMockUnitOfWork(),
      registryWriter: registry.writer as unknown as AssetRegistryWriter<UnitHandle>,
      listLanguages: () => Promise.resolve([]),
      mediaDrafts: createMockMediaDraftsRepository(),
      audioVersions: createMockAudioVersionsRepository(),
      reviews: createMockReviewsRepository(),
      draftTargets: createPhonicsDraftTargets(),
    });
  });
  when('the phonics module is built', () => {
    phonics = phonicsModule({
      repository: createMockPhonicsRepository(),
      languageExists: () => Promise.resolve(true),
      objects: createMemoryObjectStore(),
      references: { usages: () => Promise.resolve([]) },
      audioVersions: { upload: () => Promise.resolve(), adopt: () => Promise.resolve() },
    });
  });

  then('its services should include the read, snapshots, syllables and sentences services', () => {
    expect(Object.keys(library.services).sort()).toEqual(expect.arrayContaining(['read', 'sentences', 'snapshots', 'syllables']));
    expect(typeof library.services.read.list).toBe('function');
    expect(typeof library.services.snapshots.create).toBe('function');
    expect(typeof library.services.syllables.create).toBe('function');
    expect(typeof library.services.sentences.create).toBe('function');
  });
  then('its service should include the phonics operations', () => {
    expect(typeof phonics.services.phonics.createWord).toBe('function');
  });
};

autoBindSteps([loadFeature(featurePath(__dirname, 'library.module.service.feature'))], [steps]);
