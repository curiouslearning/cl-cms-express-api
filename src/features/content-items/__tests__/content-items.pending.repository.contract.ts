import type { StepDefinitions } from 'jest-cucumber';
import type { PendingPackDeletionsRepository } from '../content-items.pending.repository';

/** Builds a fresh, empty repository. */
export type PendingPackDeletionsRepositoryFactory = () => Promise<PendingPackDeletionsRepository>;

const at = (time: string): Date => new Date(`2026-11-25T${time}:00.000Z`);
const list = (text: string): string[] => (text === '' ? [] : text.split(', '));

/** The contract every PendingPackDeletionsRepository implementation must pass (content-items.pending.repository.feature). */
export const pendingPackDeletionsRepositoryContract =
  (factory: PendingPackDeletionsRepositoryFactory): StepDefinitions =>
  ({ given, when, then, and }) => {
    let repo: PendingPackDeletionsRepository;
    let removed = 0;

    given('an empty pending pack deletions repository', async () => {
      repo = await factory();
      removed = 0;
    });

    when(/^"(.*)" is recorded as deleted by "(.*)" at (\S+)$/, async (itemId: string, by: string, time: string) => {
      await repo.add({ itemId, deletedBy: by, deletedAt: at(time) });
    });

    then(/^the pending deletions should be "(.*)"$/, async (ids: string) => {
      expect((await repo.findAll()).map((row) => row.itemId)).toEqual(list(ids));
    });

    and(/^"(.*)" should be pending as deleted by "(.*)" at (\S+)$/, async (itemId: string, by: string, time: string) => {
      expect((await repo.findAll()).find((row) => row.itemId === itemId)).toEqual({ itemId, deletedBy: by, deletedAt: at(time) });
    });

    when(/^I remove the pending deletions "(.*)"$/, async (ids: string) => {
      removed = await repo.remove(list(ids));
    });

    then(/^(\d+) pending deletions? should have been removed$/, (count: string) => {
      expect(removed).toBe(Number(count));
    });

    when(/^I change the "deletedBy" of a returned record$/, async () => {
      const [row] = await repo.findAll();
      if (row) row.deletedBy = 'changed';
    });
  };
