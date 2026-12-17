import { autoBindSteps, loadFeature } from 'jest-cucumber';
import { featurePath } from '@test/support/test-app';
import { createMockContentItemsRepository } from '../content-items.repository.mock';
import { contentItemsRepositoryContract } from './content-items.repository.contract';

// The contract against the in-memory mock (default suite). Pins are a set the mock's pin check reads.
let pinned = new Set<string>();

autoBindSteps(
  [loadFeature(featurePath(__dirname, 'content-items.repository.feature'))],
  [
    contentItemsRepositoryContract(
      () => {
        pinned = new Set();
        return Promise.resolve(
          createMockContentItemsRepository(undefined, { pinned: (ids) => Promise.resolve(new Set(ids.filter((id) => pinned.has(id)))) }),
        );
      },
      (itemId) => {
        pinned.add(itemId);
        return Promise.resolve();
      },
    ),
  ],
);
