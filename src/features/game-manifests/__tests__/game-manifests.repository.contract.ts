import type { StepDefinitions } from 'jest-cucumber';
import type {
  GameManifestEntryRecord,
  GameManifestRecord,
  GameManifestsRepository,
  StoredGameManifest,
} from '../game-manifests.repository';
import type { GameManifestPurpose, GameManifestState } from '../game-manifests.types';

/** Builds a fresh repository holding exactly these manifests (in insertion order) and games. */
export type GameManifestsRepositoryFactory = (
  manifests: GameManifestRecord[],
  entries: GameManifestEntryRecord[],
) => Promise<GameManifestsRepository>;

const AT = new Date('2026-12-16T10:00:00.000Z');
const LATER = new Date('2026-12-17T09:00:00.000Z');

const list = (text: string): string[] => (text === '' ? [] : text.split(', '));

const manifestRow = (id: string, purpose: GameManifestPurpose, langCode: string, name: string, state: GameManifestState = 'production'): GameManifestRecord => ({
  id,
  purpose,
  state,
  langCode,
  name,
  description: '',
  version: 1,
  createdAt: AT,
  createdBy: 'system',
  updatedAt: AT,
  updatedBy: 'system',
});

/** A game from its app key, at a position: pins `e-1`, `c-1` (book games) and `l-1`. */
export const entryRow = (manifestId: string, appKey: string, position: number, at = AT, by = 'system'): GameManifestEntryRecord => {
  const [engineSlug = '', bookSlug = ''] = appKey.split(':');
  return {
    manifestId,
    appKey,
    engineSlug,
    bookSlug,
    position,
    engineItemId: 'e-1',
    coreItemId: bookSlug === '' ? null : 'c-1',
    langItemId: 'l-1',
    title: null,
    enabled: true,
    updatedAt: at,
    updatedBy: by,
  };
};

const games = (manifestId: string, keys: string, at = AT, by = 'system'): GameManifestEntryRecord[] =>
  list(keys).map((key, index) => entryRow(manifestId, key, index + 1, at, by));

const label = (entry: GameManifestEntryRecord): string => `${entry.manifestId}/${entry.appKey}@${String(entry.position)}`;

/** The contract every GameManifestsRepository implementation must pass (game-manifests.repository.feature). */
export const gameManifestsRepositoryContract =
  (factory: GameManifestsRepositoryFactory): StepDefinitions =>
  ({ given, when, then, and }) => {
    let repo: GameManifestsRepository;
    let seedManifests: GameManifestRecord[] = [];
    let seedEntries: GameManifestEntryRecord[] = [];
    let built = false;
    let inserted: Awaited<ReturnType<GameManifestsRepository['insert']>> | undefined;
    let written: StoredGameManifest | undefined;
    let failure: unknown;
    let removal: boolean | undefined;
    let deleted = 0;

    const ready = async (): Promise<GameManifestsRepository> => {
      if (!built) {
        repo = await factory(seedManifests, seedEntries);
        built = true;
      }
      return repo;
    };

    given('a manifests repository holding:', (table: Record<string, string>[]) => {
      seedManifests = table.map((row) =>
        manifestRow(
          row['id'] ?? '',
          (row['purpose'] ?? 'other') as GameManifestPurpose,
          row['langCode'] ?? '',
          row['name'] ?? '',
          (row['state'] ?? 'production') as GameManifestState,
        ),
      );
      seedEntries = [];
      built = false;
      failure = undefined;
    });

    and(/^the manifest "(.*)" holding the games "(.*)"$/, (id: string, keys: string) => {
      seedEntries.push(...games(id, keys));
    });

    // #122: the state.
    then(/^the manifests in the state "(.*)" should be "(.*)"$/, async (state: string, ids: string) => {
      expect((await (await ready()).findAll({ state: state as GameManifestState })).map((row) => row.id)).toEqual(list(ids));
    });

    and(/^the manifests of the language "(.*)" in the state "(.*)" should be "(.*)"$/, async (code: string, state: string, ids: string) => {
      expect((await (await ready()).findAll({ langCode: code, state: state as GameManifestState })).map((row) => row.id)).toEqual(list(ids));
    });

    when(/^I write the state of "(.*)" as "(.*)"$/, async (id: string, state: string) => {
      written = await (await ready()).write(id, (current) => Promise.resolve({ manifest: { ...current.manifest, state: state as GameManifestState }, entries: current.entries }));
    });

    then(/^the manifest "(.*)" should be in the state "(.*)"$/, async (id: string, state: string) => {
      expect(written?.manifest.state).toBe(state);
      expect((await (await ready()).findById(id))?.state).toBe(state);
    });

    then(/^all manifests should be "(.*)"$/, async (ids: string) => {
      expect((await (await ready()).findAll()).map((row) => row.id)).toEqual(list(ids));
    });

    and(/^the manifests of the language "([^"]*)" should be "(.*)"$/, async (code: string, ids: string) => {
      expect((await (await ready()).findAll({ langCode: code })).map((row) => row.id)).toEqual(list(ids));
    });

    and(/^the manifests of the purpose "(.*)" should be "(.*)"$/, async (purpose: string, ids: string) => {
      expect((await (await ready()).findAll({ purpose: purpose as GameManifestPurpose })).map((row) => row.id)).toEqual(list(ids));
    });

    and(/^the manifests of the language "(.*)" and the purpose "(.*)" should be "(.*)"$/, async (code: string, purpose: string, ids: string) => {
      const rows = await (await ready()).findAll({ langCode: code, purpose: purpose as GameManifestPurpose });
      expect(rows.map((row) => row.id)).toEqual(list(ids));
    });

    then(
      /^the manifest "(.*)" should have the purpose "(.*)", the language "(.*)", the name "(.*)" and the version (\d+)$/,
      async (id: string, purpose: string, langCode: string, name: string, version: string) => {
        expect(await (await ready()).findById(id)).toMatchObject({ id, purpose, langCode, name, version: Number(version), description: '', createdBy: 'system', createdAt: AT });
      },
    );

    and(/^finding the manifest "(.*)" should give nothing$/, async (id: string) => {
      expect(await (await ready()).findById(id)).toBeUndefined();
    });

    and(/^the language manifest of "(.*)" should be (?:"(.*)"|nothing)$/, async (code: string, id: string | undefined) => {
      expect((await (await ready()).findLanguageManifest(code))?.id).toBe(id);
    });

    then(/^the games of "(.*)" should be "(.*)"$/, async (ids: string, labels: string) => {
      expect((await (await ready()).findEntries(list(ids))).map(label)).toEqual(list(labels));
    });

    and(
      /^the game "(.*)\/(.*)" should have the book "(.*)", the pins "(.*)", no title, on$/,
      async (manifestId: string, appKey: string, book: string, pins: string) => {
        const entry = (await (await ready()).findEntries([manifestId])).find((row) => row.appKey === appKey);
        const [engine, core, lang] = pins.split(', ').map((pin) => (pin === '-' ? null : pin));
        expect(entry).toEqual({
          manifestId,
          appKey,
          engineSlug: appKey.split(':')[0],
          bookSlug: book,
          position: entry?.position,
          engineItemId: engine,
          coreItemId: core,
          langItemId: lang,
          title: null,
          enabled: true,
          updatedAt: AT,
          updatedBy: 'system',
        });
      },
    );

    when(
      /^I insert the manifest "(.*)" of purpose "(.*)" for "(.*)" holding the games "(.*)"$/,
      async (id: string, purpose: string, langCode: string, keys: string) => {
        const store = await ready();
        inserted = undefined;
        failure = undefined;
        try {
          inserted = await store.insert({
            manifest: manifestRow(id, purpose as GameManifestPurpose, langCode, `Manifest ${id}`),
            entries: games(id, keys),
          });
        } catch (error: unknown) {
          failure = error;
        }
      },
    );

    then(/^the insert should give the manifest "(.*)" with (\d+) games?$/, (id: string, count: string) => {
      expect(failure).toBeUndefined();
      expect(typeof inserted === 'object' ? { id: inserted.manifest.id, games: inserted.entries.length } : inserted).toEqual({
        id,
        games: Number(count),
      });
    });

    then(/^the insert should say "(.*)"$/, (answer: string) => {
      expect(inserted).toBe(answer);
    });

    when(
      /^I write "(.*)" as version (\d+) by "(.*)" holding the games "(.*)"$/,
      async (id: string, version: string, by: string, keys: string) => {
        const store = await ready();
        written = undefined;
        failure = undefined;
        try {
          written = await store.write(id, (current) =>
            Promise.resolve({
              manifest: { ...current.manifest, version: Number(version), updatedAt: LATER, updatedBy: by },
              entries: games(id, keys, LATER, by),
            }),
          );
        } catch (error: unknown) {
          failure = error;
        }
      },
    );

    when(/^I write "(.*)" with the id "(.*)" and the language "(.*)"$/, async (id: string, otherId: string, langCode: string) => {
      written = await (await ready()).write(id, (current) =>
        Promise.resolve({ manifest: { ...current.manifest, id: otherId, langCode, version: 2 }, entries: current.entries }),
      );
    });

    when(/^I write "(.*)" returning nothing$/, async (id: string) => {
      written = await (await ready()).write(id, () => Promise.resolve(undefined));
    });

    then(/^the write should give version (\d+) with the games "(.*)"$/, (version: string, labels: string) => {
      expect(written?.manifest.version).toBe(Number(version));
      expect(written?.entries.map((entry) => `${entry.appKey}@${String(entry.position)}`)).toEqual(list(labels));
    });

    then('the write should give nothing', () => {
      expect(written).toBeUndefined();
    });

    when(/^I write "(.*)" and the write fails after changing the games$/, async (id: string) => {
      failure = undefined;
      try {
        await (await ready()).write(id, (current) => {
          current.entries.splice(0, current.entries.length);
          current.manifest.version = 9;
          return Promise.reject(new Error('refused'));
        });
      } catch (error: unknown) {
        failure = error;
      }
    });

    then(/^the (?:insert|write|removal) should have failed with "(.*)"$/, (message: string) => {
      expect(failure).toBeInstanceOf(Error);
      expect((failure as Error).message).toBe(message);
    });

    and(/^the manifest "(.*)" should have the version (\d+), updated by "(.*)"$/, async (id: string, version: string, by: string) => {
      expect(await (await ready()).findById(id)).toMatchObject({ version: Number(version), updatedBy: by });
    });

    when(/^two writes of "(.*)" each add one game at once$/, async (id: string) => {
      const store = await ready();
      const addOne = (key: string) =>
        store.write(id, async (current) => {
          // Yield between the read and the write, so unserialised writes would lose one of the two games.
          await new Promise((resolve) => setTimeout(resolve, 5));
          return {
            manifest: { ...current.manifest, version: current.manifest.version + 1, updatedAt: LATER, updatedBy: 'editor@example.org' },
            entries: [...current.entries, entryRow(id, key, current.entries.length + 1, LATER, 'editor@example.org')],
          };
        });
      await Promise.all([addOne('letter-trace'), addOne('crwp:the-bird')]);
    });

    and(/^the manifest "(.*)" should hold (\d+) games$/, async (id: string, count: string) => {
      const entries = await (await ready()).findEntries([id]);
      expect(entries.map((entry) => entry.position)).toEqual(Array.from({ length: Number(count) }, (_, index) => index + 1));
    });

    when(/^I remove "(.*)" with a check that refuses$/, async (id: string) => {
      failure = undefined;
      try {
        await (await ready()).remove(id, () => {
          throw new Error('refused');
        });
      } catch (error: unknown) {
        failure = error;
      }
    });

    when(/^I remove "(.*)"$/, async (id: string) => {
      removal = await (await ready()).remove(id, () => undefined);
    });

    then(/^the removal should say (true|false)$/, (answer: string) => {
      expect(removal).toBe(answer === 'true');
    });

    when(/^I delete the manifests of "(.*)"$/, async (code: string) => {
      deleted = await (await ready()).deleteByLanguage(code);
    });

    then(/^(\d+) manifests should have been deleted$/, (count: string) => {
      expect(deleted).toBe(Number(count));
    });

    when(/^I change the name of a returned "(.*)" and the title of its first returned game$/, async (id: string) => {
      const store = await ready();
      const row = await store.findById(id);
      if (row) row.name = 'changed';
      const [first] = await store.findEntries([id]);
      if (first) first.title = 'changed';
      const all = await store.findAll();
      for (const each of all) each.name = 'changed';
    });

    then(/^the step "(.*)" should (not )?be done$/, async (name: string, not: string | undefined) => {
      expect(await (await ready()).stepDone(name)).toBe(not === undefined);
    });

    when(/^I record the step "(.*)"$/, async (name: string) => {
      await (await ready()).recordStep(name, LATER);
    });
  };
