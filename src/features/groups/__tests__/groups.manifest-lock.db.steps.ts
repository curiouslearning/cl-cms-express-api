import { eq, sql } from 'drizzle-orm';
import { autoBindSteps, loadFeature, type StepDefinitions } from 'jest-cucumber';
import { gameManifestsTable, lockGameManifestIn } from '@/features/game-manifests';
import type { DbTx } from '@/shared/data/asset-registry';
import { createPostgresRepositories, type Repositories } from '@/shared/data/repositories';
import { captureError } from '@test/support/service-steps';
import { eventually, resetTestDatabase, testDatabase } from '@test/support/database';
import { featurePath } from '@test/support/test-app';
import { groupManifestsTable } from '../groups.schema';

const at = new Date('2026-12-29T10:00:00.000Z');
const BY = 'editor@curiouslearning.org';

/** A promise and the function that settles it: holds a transaction open until the scenario lets it go. */
const gate = (): { wait: Promise<void>; open: () => void } => {
  let open = (): void => undefined;
  const wait = new Promise<void>((resolve) => {
    open = resolve;
  });
  return { wait, open };
};

/** Lets the held transaction go; also after a scenario that failed before it did, so the next one is not kept waiting. */
let release: () => void = () => undefined;
afterEach(() => {
  release();
});

const steps: StepDefinitions = ({ given, when, then, and }) => {
  let repos: Repositories;
  let held: Promise<unknown> | undefined;
  let giving: Promise<unknown> | undefined;
  let deleting: Promise<unknown> | undefined;
  let deletedLanguage: unknown;

  /** Starts a transaction on its own connection, runs `first`, then waits until released and runs `last`. */
  const hold = async (first: (tx: DbTx) => Promise<void>, last: (tx: DbTx) => Promise<void> = () => Promise.resolve()): Promise<void> => {
    const started = gate();
    const go = gate();
    release = go.open;
    held = testDatabase().db.transaction(async (tx) => {
      await first(tx);
      started.open();
      await go.wait;
      await last(tx);
    });
    await started.wait;
  };

  given(/^a fresh database with the pilot manifest "(.*)" and the group "(.*)"$/, async (manifestId: string, groupId: string) => {
    await resetTestDatabase();
    repos = createPostgresRepositories(testDatabase().db);
    const made = { version: 1, description: '', createdAt: at, createdBy: BY, updatedAt: at, updatedBy: BY };
    await repos.gameManifests.insert({ manifest: { id: manifestId, purpose: 'pilot', state: 'development', langCode: 'fr', name: 'French pilot', ...made }, entries: [] });
    await repos.groups.insert({ id: groupId, code: 'pilot-north', name: 'North', status: 'open', ...made });
  });

  given(/^a delete has locked the manifest "(.*)" and not yet finished$/, (id: string) =>
    hold(
      async (tx) => {
        await tx.select({ id: gameManifestsTable.id }).from(gameManifestsTable).where(eq(gameManifestsTable.id, id)).for('update');
      },
      async (tx) => {
        await tx.delete(gameManifestsTable).where(eq(gameManifestsTable.id, id));
      },
    ),
  );

  given(/^a write has given the manifest "(.*)" to "(.*)" and not yet committed$/, (manifestId: string, groupId: string) =>
    // What a group's write does inside its transaction: lock the manifest, then store the row.
    hold(async (tx) => {
      expect(await lockGameManifestIn(tx, manifestId)).toBe(true);
      await tx.insert(groupManifestsTable).values({ groupId, langCode: 'fr', manifestId, givenAt: at, givenBy: BY });
    }),
  );

  when(/^the manifest "(.*)" is deleted unless a group lists it$/, (id: string) => {
    deleting = captureError(() =>
      repos.gameManifests.remove(id, (_manifest, groups) => {
        if (groups.length > 0) throw new Error(groups.map(({ code }) => code).join(', '));
      }),
    );
  });

  when(/^the language "(.*)" is deleted$/, (code: string) => {
    deleting = captureError(async () => {
      deletedLanguage = await repos.languages.deleteByCode(code);
    });
  });

  // Seen in the database, so the scenario fails when nothing waits, whatever order the two sides finish in.
  then("it should be waiting for the held transaction's lock", () =>
    eventually(async () => {
      const waiting = await testDatabase().db.execute<{ n: number }>(
        sql`select count(*)::int as n from pg_stat_activity where datname = current_database() and wait_event_type = 'Lock'`,
      );
      expect(waiting.rows[0]?.n).toBe(1);
    }),
  );

  then(/^the language "(.*)" and the manifest "(.*)" should be gone$/, async (code: string, id: string) => {
    expect(await deleting).toBeUndefined();
    expect(deletedLanguage).toEqual({ reviewerIds: [], groupIds: ['g-1'] });
    expect(await repos.languages.findByCode(code)).toBeUndefined();
    expect(await repos.gameManifests.findById(id)).toBeUndefined();
  });

  when('the held write commits', async () => {
    release();
    await held;
  });

  then(/^the delete should have been told of the groups "(.*)" and deleted nothing$/, async (codes: string) => {
    expect(await deleting).toMatchObject({ message: codes });
    expect(await repos.gameManifests.findById('m-1')).toBeDefined();
  });

  given(/^the manifest "(.*)" is deleted$/, async (id: string) => {
    expect(await repos.gameManifests.remove(id, () => undefined)).toBe(true);
  });

  when(/^the manifest "(.*)" is given to "(.*)"$/, (manifestId: string, groupId: string) => {
    giving = captureError(() =>
      repos.groups.write(groupId, ({ group }) => ({
        group: { ...group, version: group.version + 1 },
        manifests: [{ groupId, langCode: 'fr', manifestId, givenAt: at, givenBy: BY }],
      })),
    );
  });

  when('the held delete removes the manifest and commits', async () => {
    release();
    await held;
  });

  then(/^the change should be refused with (\d+)$/, async (status: string) => {
    expect(await giving).toMatchObject({ status: Number(status) });
  });

  and(/^the group "(.*)" should list "(.*)" at version (\d+)$/, async (id: string, manifestIds: string, version: string) => {
    const stored = await repos.groups.findById(id);
    expect(stored?.manifests.map(({ manifestId }) => manifestId).join(', ')).toBe(manifestIds);
    expect(stored?.group.version).toBe(Number(version));
  });
};

autoBindSteps([loadFeature(featurePath(__dirname, 'groups.manifest-lock.db.feature'))], [steps]);
