import { eq } from 'drizzle-orm';
import { autoBindSteps, loadFeature, type StepDefinitions } from 'jest-cucumber';
import { gameManifestsTable } from '@/features/game-manifests';
import type { DbTx } from '@/shared/data/asset-registry';
import { createPostgresRepositories, type Repositories } from '@/shared/data/repositories';
import { captureError } from '@test/support/service-steps';
import { resetTestDatabase, testDatabase } from '@test/support/database';
import { featurePath } from '@test/support/test-app';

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

const steps: StepDefinitions = ({ given, when, then, and }) => {
  let repos: Repositories;
  let held: Promise<unknown> | undefined;
  let release: () => void = () => undefined;
  let giving: Promise<unknown> | undefined;

  /** Starts a transaction on its own connection, runs `first`, then waits until released and runs `last`. */
  const hold = async (first: (tx: DbTx) => Promise<void>, last: (tx: DbTx) => Promise<void>): Promise<void> => {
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

  and('the held delete removes the manifest and commits', async () => {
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
