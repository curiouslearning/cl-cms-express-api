import type { StepDefinitions } from 'jest-cucumber';
import { neverPublishedFixtures, publishingFixtures } from '../publishing.fixtures';
import type {
  DeliveryRecord,
  PublishingRepository,
  PublishStateRecord,
  RebuildStateRecord,
} from '../publishing.repository';
import type { RebuildMode } from '../publishing.types';

/** Builds a repository holding `seed`, or holding nothing at all when `seed` is null. */
export type PublishingRepositoryFactory = (seed: DeliveryRecord | null) => Promise<PublishingRepository>;

const rebuilding = (): DeliveryRecord => {
  const base = publishingFixtures();
  return {
    ...base,
    rebuild: { ...base.rebuild, state: 'running', running: true, phase: 'writing', currentItem: 'ftm/en' },
  };
};

const publishing = (): DeliveryRecord => {
  const base = publishingFixtures();
  return {
    ...base,
    publish: { ...base.publish, state: 'running', running: true, runningRevision: 3, finishedAt: null },
  };
};

const STATES: Record<string, () => DeliveryRecord | null> = {
  'the fixtures': publishingFixtures,
  'never published': neverPublishedFixtures,
  rebuilding,
  publishing,
  nothing: () => null,
};

const state = (name: string): DeliveryRecord | null => {
  const make = STATES[name];
  if (!make) throw new Error(`Unknown delivery state "${name}"`);
  return make();
};

/** The contract every PublishingRepository implementation must pass (publishing.repository.feature). */
export const publishingRepositoryContract =
  (factory: PublishingRepositoryFactory): StepDefinitions =>
  ({ given, when, then, and }) => {
    let repo: PublishingRepository;
    let rebuild: RebuildStateRecord | undefined;
    let publish: PublishStateRecord | undefined;

    given(/^a publishing repository whose stored state is "(.*)"$/, async (name: string) => {
      repo = await factory(state(name));
      rebuild = undefined;
      publish = undefined;
    });

    then(/^the delivery state should equal "(.*)"$/, async (name: string) => {
      expect(await repo.delivery()).toEqual(state(name));
    });

    when(
      /^a "(.*)" rebuild is requested at "(.*)" for "(.*)"$/,
      async (mode: string, at: string, reason: string) => {
        rebuild = await repo.requestRebuild({
          mode: mode as RebuildMode,
          fresh: false,
          reason,
          requestedBy: 'editor@curiouslearning.org',
          at: new Date(at),
        });
      },
    );

    then(
      /^the rebuild should be "(.*)" with request (\d+), completion (\d+), (nothing|something) scheduled and (?:no pending reasons|the pending reasons "(.*)")$/,
      (name: string, requestId: string, completionId: string, scheduled: string, reasons: string | undefined) => {
        expect(rebuild).toMatchObject({
          state: name,
          requestId: Number(requestId),
          completionId: Number(completionId),
          scheduled: scheduled === 'something',
          pendingReasons: reasons === undefined ? [] : reasons.split(', '),
        });
      },
    );

    and(/^the rebuild should have started and finished at "(.*)"$/, (at: string) => {
      expect(rebuild?.startedAt?.toISOString()).toBe(at);
      expect(rebuild?.finishedAt?.toISOString()).toBe(at);
    });

    and(
      /^the rebuild result should have written (\d+) and skipped (\d+) of (\d+)$/,
      (written: string, skipped: string, total: string) => {
        expect(rebuild?.lastResult).toEqual({
          ok: true,
          written: Number(written),
          skipped: Number(skipped),
          deleted: 0,
          total: Number(total),
          ms: 0,
          errors: [],
        });
      },
    );

    when(/^a publish is requested at "(.*)"$/, async (at: string) => {
      publish = await repo.requestPublish({ requestedBy: 'editor@curiouslearning.org', at: new Date(at) });
    });

    then(
      /^the publish should be "(.*)" representing revision (\d+) of (\d+)$/,
      (name: string, represented: string, intended: string) => {
        expect(publish).toMatchObject({
          state: name,
          representedRevision: Number(represented),
          intendedRevision: Number(intended),
        });
      },
    );

    and(
      /^the publish result should have copied (\d+) and found (\d+) up to date of (\d+)$/,
      (copied: string, upToDate: string, total: string) => {
        expect(publish?.lastResult).toEqual({
          ok: true,
          copied: Number(copied),
          upToDate: Number(upToDate),
          deleted: 0,
          total: Number(total),
          ms: 0,
          error: null,
          cdnInvalidated: null,
          cdnError: null,
        });
      },
    );

    and(/^the last publish should be at "(.*)"$/, async (at: string) => {
      expect((await repo.delivery()).lastPublishAt?.toISOString()).toBe(at);
    });

    and('the stored delivery state should match what the requests returned', async () => {
      const stored = await repo.delivery();
      if (rebuild) expect(stored.rebuild).toEqual(rebuild);
      if (publish) expect(stored.publish).toEqual(publish);
    });
  };
