import { eq, inArray } from 'drizzle-orm';
import { autoBindSteps, loadFeature, type StepDefinitions } from 'jest-cucumber';
import { contentItemsTable } from '@/features/content-items';
import type { DbTx } from '@/shared/data/asset-registry';
import { createPostgresRepositories, type Repositories } from '@/shared/data/repositories';
import { resetTestDatabase, testDatabase } from '@test/support/database';
import { featurePath } from '@test/support/test-app';
import { gameManifestEntriesTable } from '../game-manifests.schema';
import type { StoredGameManifest } from '../game-manifests.repository';

const MANIFEST = 'm-fr-pin-lock';
const at = new Date('2026-12-17T00:00:00.000Z');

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
  let pinning: Promise<unknown> | undefined;
  let deleting: Promise<{ deleted: string[]; pinned: string[] }> | undefined;

  /** Starts a transaction on its own connection, runs `first`, then waits until released and runs `then`. */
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

  const pinOf = async (): Promise<string | undefined> =>
    (await testDatabase().db.select().from(gameManifestEntriesTable).where(eq(gameManifestEntriesTable.manifestId, MANIFEST)))[0]?.langItemId;

  const change = (edit: (entry: StoredGameManifest['entries'][number]) => StoredGameManifest['entries'][number]) =>
    repos.gameManifests.write(MANIFEST, (current) =>
      Promise.resolve({ manifest: { ...current.manifest, version: current.manifest.version + 1 }, entries: current.entries.map(edit) }),
    );

  given(/^a fresh database with a French language manifest pinning "(.*)"$/, async (itemId: string) => {
    await resetTestDatabase();
    repos = createPostgresRepositories(testDatabase().db);
    held = undefined;
    pinning = undefined;
    deleting = undefined;
    const stored = await repos.gameManifests.insert({
      manifest: { id: MANIFEST, purpose: 'language', state: 'production', langCode: 'fr', name: 'French', description: '', version: 1, createdAt: at, createdBy: 'system', updatedAt: at, updatedBy: 'system' },
      entries: [
        { manifestId: MANIFEST, appKey: 'ftm', engineSlug: 'ftm', bookSlug: '', position: 1, engineItemId: null, coreItemId: null, langItemId: itemId, title: null, enabled: true, updatedAt: at, updatedBy: 'system' },
      ],
    });
    expect(typeof stored).toBe('object');
  });

  given(/^a delete has locked "(.*)" and not yet finished$/, async (itemId: string) => {
    // The first statement of deleteUnpinned's transaction, then (on release) its delete.
    await hold(
      async (tx) => {
        await tx.select({ id: contentItemsTable.id }).from(contentItemsTable).where(eq(contentItemsTable.id, itemId)).for('update');
      },
      async (tx) => {
        await tx.delete(contentItemsTable).where(eq(contentItemsTable.id, itemId));
      },
    );
  });

  given(/^a manifest write has pinned "(.*)" and not yet committed$/, async (itemId: string) => {
    // What a manifest write does inside its transaction: lock the newly pinned version, then store the game.
    await hold(async (tx) => {
      await tx.select({ id: contentItemsTable.id }).from(contentItemsTable).where(inArray(contentItemsTable.id, [itemId])).for('key share');
      await tx.update(gameManifestEntriesTable).set({ langItemId: itemId }).where(eq(gameManifestEntriesTable.manifestId, MANIFEST));
    });
  });

  when(/^the manifest's "(.*)" game is pinned to "(.*)"$/, (appKey: string, itemId: string) => {
    pinning = change((entry) => (entry.appKey === appKey ? { ...entry, langItemId: itemId } : entry)).then(
      () => undefined,
      (error: unknown) => error,
    );
  });

  when(/^the manifest's "(.*)" game is switched off$/, async (appKey: string) => {
    await change((entry) => (entry.appKey === appKey ? { ...entry, enabled: false } : entry));
  });

  and('the held delete removes the version and commits', async () => {
    release();
    await held;
  });

  when(/^the versions "(.*)" are deleted unless pinned$/, (itemId: string) => {
    deleting = repos.contentItems.deleteUnpinned([itemId]);
  });

  given(/^the version "(.*)" is deleted unless pinned$/, async (itemId: string) => {
    expect(await repos.contentItems.deleteUnpinned([itemId])).toEqual({ deleted: [itemId], pinned: [] });
  });

  given(/^the version "(.*)" is gone without the pin check$/, async (itemId: string) => {
    expect(await repos.contentItems.deleteByIds([itemId])).toBe(1);
  });

  and('the held manifest write commits', async () => {
    release();
    await held;
  });

  then(/^the pin should be refused with "(.*)"$/, async (code: string) => {
    expect(await pinning).toMatchObject({ status: 422, code });
  });

  then(/^the manifest's "(.*)" game should still pin "(.*)"$/, async (_appKey: string, itemId: string) => {
    expect(await pinOf()).toBe(itemId);
  });

  then(/^the delete should have kept "(.*)" as pinned and deleted nothing$/, async (itemId: string) => {
    expect(await deleting).toEqual({ deleted: [], pinned: [itemId] });
  });

  and(/^the version "(.*)" should still exist$/, async (itemId: string) => {
    expect(await repos.contentItems.findById(itemId)).toBeDefined();
  });
};

autoBindSteps([loadFeature(featurePath(__dirname, 'game-manifests.pin-lock.db.feature'))], [steps]);
