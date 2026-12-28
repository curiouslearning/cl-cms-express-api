import { randomUUID } from 'node:crypto';
import type { StepDefinitions } from 'jest-cucumber';
import type { AssetRegistryWriter, AssetType } from '@/shared/data/asset-registry';
import type { LibraryAssetRecord, LibraryRepository } from '../library.repository';

/** The registry writer bound to one unit of work (a Postgres transaction or a mock unit). */
export type BoundRegistry = {
  [K in keyof AssetRegistryWriter<never>]: AssetRegistryWriter<never>[K] extends (tx: never, ...args: infer A) => infer R
    ? (...args: A) => R
    : never;
};

export interface RegistryHarness {
  /** Runs `work` in one all-or-nothing unit; a throw undoes everything the unit did. */
  run: <T>(work: (registry: BoundRegistry) => Promise<T>) => Promise<T>;
  repository: LibraryRepository;
}

const AT = Date.parse('2026-11-06T00:00:00.000Z');
let tick = 0;
const nextTime = (): Date => new Date(AT + (tick += 1) * 1000);

/** The contract every registry implementation must pass (library.repository.feature). */
export const registryContract =
  (factory: () => Promise<RegistryHarness>): StepDefinitions =>
  ({ when, then }) => {
    let harness: RegistryHarness;
    const ids = new Map<string, string>();
    let failed = false;
    let live = new Map<string, Partial<Record<AssetType, number>>>();
    let racing: string[] = [];
    let before: LibraryAssetRecord[] = [];

    const idOf = (name: string): string => {
      let id = ids.get(name);
      if (!id) {
        id = randomUUID();
        ids.set(name, id);
      }
      return id;
    };
    const rowOf = async (name: string): Promise<LibraryAssetRecord> => {
      const row = await harness.repository.findAsset(idOf(name));
      if (!row) throw new Error(`No registry row "${name}"`);
      return row;
    };
    const attempt = async (work: () => Promise<unknown>): Promise<void> => {
      failed = false;
      try {
        await work();
      } catch {
        failed = true;
      }
    };
    const entry = (id: string, languageCode: string, text: string, type: AssetType = 'word') => ({
      id,
      languageCode,
      type,
      text,
      contentFingerprint: 'c1',
      audioFingerprint: null,
      at: nextTime(),
    });

    const register = async (text: string, languageCode: string, name: string): Promise<void> => {
      await harness.run((registry) => registry.register(entry(idOf(name), languageCode, text)));
    };

    beforeEach(async () => {
      harness = await factory();
      ids.clear();
      failed = false;
      racing = [];
    });

    // Git Issue #39: each recording is of a sound named after it.
    when(/^I touch "([^"]*)" with the audio fingerprint "([^"]*)" made of the recordings "([^"]*)"( in a unit that then fails)?$/, async (name: string, audioFingerprint: string, recordings: string, fails: string | undefined) => {
      await attempt(() =>
        harness.run(async (registry) => {
          await registry.touch(idOf(name), { contentFingerprint: 'c1', audioFingerprint, soundAudio: recordings.split(', ').map((fingerprint) => ({ soundId: `s-${fingerprint}`, fingerprint })), at: nextTime() });
          if (fails !== undefined) throw new Error('a later step failed');
        }),
      );
      expect(failed).toBe(fails !== undefined);
    });
    when(/^I touch "([^"]*)" with the audio fingerprint "([^"]*)" made of unknown recordings$/, async (name: string, audioFingerprint: string) => {
      await harness.run((registry) => registry.touch(idOf(name), { contentFingerprint: 'c1', audioFingerprint, at: nextTime() }));
    });
    when(/^I keep that the audio fingerprint "([^"]*)" of "([^"]*)" in "([^"]*)" is made of the recordings "([^"]*)"$/, async (audioFingerprint: string, name: string, languageCode: string, recordings: string) => {
      await harness.run((registry) =>
        registry.keepSoundAudio({ id: idOf(name), languageCode, audioFingerprint, soundAudio: recordings.split(', ').map((fingerprint) => ({ soundId: `s-${fingerprint}`, fingerprint })) }),
      );
    });
    then(/^(?:no grapheme|only "([^"]*)") of "([^"]*)" should lack what its audio is made of$/, async (name: string | undefined, languageCode: string) => {
      expect(await harness.repository.graphemesWithoutSoundAudio(languageCode)).toEqual(name === undefined ? [] : [idOf(name)]);
    });
    then(/^the audio fingerprint "([^"]*)" should lead to (?:nothing|the recordings "([^"]*)")$/, async (audioFingerprint: string, recordings: string | undefined) => {
      expect(await harness.repository.soundAudioOf(audioFingerprint)).toEqual(recordings?.split(', ').map((fingerprint) => ({ soundId: `s-${fingerprint}`, fingerprint })));
    });

    when(/^I register the word "([^"]*)" in "([^"]*)" as "([^"]*)"$/, register);
    when(/^I register the word "([^"]*)" in "([^"]*)" as "([^"]*)" again$/, register);
    when(
      /^I register the (grapheme|phoneme|syllable|sentence) "([^"]*)" in "([^"]*)" as "([^"]*)"$/,
      async (type: string, text: string, languageCode: string, name: string) => {
        await harness.run((registry) => registry.register(entry(idOf(name), languageCode, text, type as AssetType)));
      },
    );
    when(/^I count the live assets( of "([^"]*)")?$/, async (_all: string | undefined, codes: string | undefined) => {
      live = await harness.repository.countLive(codes === undefined ? undefined : codes.split(','));
    });
    then(/^the live counts should be "([^"]*)"$/, (expected: string) => {
      const text = [...live.entries()]
        .sort(([a], [b]) => (a < b ? -1 : 1))
        .map(([code, byType]) => `${code}:${Object.entries(byType).sort().map(([type, n]) => `${type}=${String(n)}`).join('+')}`)
        .join(' ');
      expect(text).toBe(expected);
    });

    when(/^I register the words "([^"]*)" and "([^"]*)" in "([^"]*)" at the same time$/, async (a: string, b: string, languageCode: string) => {
      racing = [randomUUID(), randomUUID()];
      await Promise.all([
        harness.run((registry) => registry.register(entry(racing[0] ?? '', languageCode, a))),
        harness.run((registry) => registry.register(entry(racing[1] ?? '', languageCode, b))),
      ]);
    });

    when(
      /^I touch "([^"]*)" with the text "([^"]*)" and the fingerprints "([^"]*)" and "([^"]*)"$/,
      async (name: string, text: string, content: string, audio: string) => {
        await attempt(() => harness.run((registry) => registry.touch(idOf(name), { text, contentFingerprint: content, audioFingerprint: audio, at: nextTime() })));
      },
    );
    when('I touch an unknown asset', async () => {
      await attempt(() => harness.run((registry) => registry.touch(randomUUID(), { contentFingerprint: 'c', audioFingerprint: null, at: nextTime() })));
    });
    when(/^I retire "([^"]*)"$/, async (name: string) => {
      await attempt(() => harness.run((registry) => registry.retire(idOf(name), nextTime())));
    });
    when('I retire an unknown asset', async () => {
      await attempt(() => harness.run((registry) => registry.retire(randomUUID(), nextTime())));
    });
    when(/^I delete the registry rows of "([^"]*)"$/, async (languageCode: string) => {
      await harness.run((registry) => registry.deleteByLanguage(languageCode));
    });

    when(/^a unit does "([^"]*)" and then fails$/, async (work: string) => {
      before = [...(await harness.repository.listAssets('sw'))];
      await attempt(() =>
        harness.run(async (registry) => {
          if (work === 'register a new word') await registry.register(entry(randomUUID(), 'sw', 'ngoma'));
          else if (work === 'touch the book') await registry.touch(idOf('book'), { text: 'changed', contentFingerprint: 'c9', audioFingerprint: 'a9', at: nextTime() });
          else if (work === 'retire the book') await registry.retire(idOf('book'), nextTime());
          else if (work === 'delete the Swahili registry rows') await registry.deleteByLanguage('sw');
          else throw new Error(`Unknown work ${work}`);
          throw new Error('the unit fails after its registry write');
        }),
      );
    });

    then(/^the registry key of "([^"]*)" should be "([^"]*)"$/, async (name: string, key: string) => {
      expect((await rowOf(name)).key).toBe(key);
    });
    then(/^finding the key "([^"]*)" should give "([^"]*)"$/, async (key: string, name: string) => {
      expect((await harness.repository.findAssetByKey(key))?.id).toBe(idOf(name));
    });
    then(/^finding the key "([^"]*)" should give nothing$/, async (key: string) => {
      expect(await harness.repository.findAssetByKey(key)).toBeUndefined();
    });
    then(/^the registry text of "([^"]*)" should be "([^"]*)"$/, async (name: string, text: string) => {
      expect((await rowOf(name)).text).toBe(text);
    });
    then(/^the registry fingerprints of "([^"]*)" should be "([^"]*)" and "([^"]*)"$/, async (name: string, content: string, audio: string) => {
      const row = await rowOf(name);
      expect([row.contentFingerprint, row.audioFingerprint]).toEqual([content, audio]);
    });
    then(/^the registry row "([^"]*)" should have been updated after it was created$/, async (name: string) => {
      const row = await rowOf(name);
      expect(row.updatedAt.getTime()).toBeGreaterThan(row.createdAt.getTime());
    });
    then(/^the registry row "([^"]*)" should be retired$/, async (name: string) => {
      expect((await rowOf(name)).retiredAt).not.toBeNull();
    });
    then(/^the registry should hold (\d+) rows? for "([^"]*)"$/, async (count: string, languageCode: string) => {
      expect(await harness.repository.listAssets(languageCode)).toHaveLength(Number(count));
    });
    then(/^the two racing keys should be "([^"]*)" and "([^"]*)"$/, async (first: string, second: string) => {
      const keys = await Promise.all(racing.map(async (id) => (await harness.repository.findAsset(id))?.key));
      expect(keys.sort()).toEqual([first, second].sort());
    });
    then('the unit should have failed', () => {
      expect(failed).toBe(true);
    });
    then('the registry should be as it was before the unit', async () => {
      expect(failed).toBe(true);
      expect(await harness.repository.listAssets('sw')).toEqual(before);
    });
  };
