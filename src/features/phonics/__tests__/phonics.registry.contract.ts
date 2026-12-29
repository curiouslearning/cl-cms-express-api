import { randomUUID } from 'node:crypto';
import type { StepDefinitions } from 'jest-cucumber';
import type { AssetRegistryWriter } from '@/shared/data/asset-registry';
import type { LibraryAssetRecord, LibraryRepository } from '@/features/library';
import { graphemeFacts, phonemeFacts, wordFacts } from '../phonics.registry';
import type { PhonicsRepository, SoundRecord } from '../phonics.repository';

export type RegistryCall = 'register' | 'touch' | 'retire';

/** Wraps a writer so a chosen call performs its real write and then throws. */
export function failingRegistry<Tx>(inner: AssetRegistryWriter<Tx>, failAfter: { call: RegistryCall | null }): AssetRegistryWriter<Tx> {
  const after = async (call: RegistryCall, work: Promise<void>): Promise<void> => {
    await work;
    if (failAfter.call === call) throw new Error(`The registry failed after ${call}`);
  };
  return {
    register: (tx, entry) => after('register', inner.register(tx, entry)),
    touch: (tx, id, change) => after('touch', inner.touch(tx, id, change)),
    keepSoundAudio: (tx, grapheme) => inner.keepSoundAudio(tx, grapheme),
    retire: (tx, id, at) => after('retire', inner.retire(tx, id, at)),
    deleteByLanguage: (tx, code) => inner.deleteByLanguage(tx, code),
  };
}

export interface RegistryRig {
  repo: PhonicsRepository;
  library: LibraryRepository;
  failAfter: { call: RegistryCall | null };
}

const AT = Date.parse('2026-11-06T00:00:00.000Z');
let tick = 0;
const nextTime = (): Date => new Date(AT + (tick += 1) * 1000);

const BASE_GRAPHEME = '10000000-0000-4000-8000-000000000003'; // "c"
const BASE_PHONEME = '20000000-0000-4000-8000-000000000003';
const BASE_SOUND = '30000000-0000-4000-8000-000000000003';
const OTHER_PHONEME = '20000000-0000-4000-8000-000000000001'; // "a"

export const phonicsRegistryContract =
  (factory: () => Promise<RegistryRig>): StepDefinitions =>
  ({ given, when, then }) => {
    let rig: RegistryRig;
    let failed = false;
    let before = '';

    const snapshot = async (): Promise<string> => {
      const graphemes = await rig.repo.listGraphemes('en');
      const sounds = await rig.repo.listSounds(graphemes.map((g) => g.id));
      const words = await rig.repo.listWords('en');
      return JSON.stringify({
        graphemes,
        phonemes: await rig.repo.listPhonemes('en'),
        sounds,
        words,
        segments: await rig.repo.listSegments(words.map((w) => w.id)),
        registry: await rig.library.listAssets('en'),
      });
    };

    const word = (text: string) => ({
      id: randomUUID(),
      languageCode: 'en',
      text,
      gloss: null,
      tags: null,
      audioKey: null,
      audioType: null,
      audioFingerprint: null,
      audioBytes: null,
      createdAt: nextTime(),
      updatedAt: nextTime(),
    });
    const wordNamed = async (text: string) => {
      const row = await rig.repo.findWordByText('en', text);
      if (!row) throw new Error(`No word ${text}`);
      return row;
    };

    const operations: Record<string, () => Promise<unknown>> = {
      'create a grapheme': () =>
        rig.repo.insertGrapheme({ id: randomUUID(), languageCode: 'en', text: 'ng', notes: '', imageKey: null, imageType: null, imageFingerprint: null, imageBytes: null, createdAt: nextTime(), updatedAt: nextTime() }),
      'create a phoneme': () =>
        rig.repo.insertPhoneme({ id: randomUUID(), languageCode: 'en', label: '/ng/', ipa: null, createdAt: nextTime(), updatedAt: nextTime() }),
      'create a word': () => rig.repo.insertWord(word('dog'), [BASE_SOUND]),
      'rename a grapheme': () => rig.repo.updateGrapheme(BASE_GRAPHEME, { text: 'C', updatedAt: nextTime() }),
      'rename a phoneme': () => rig.repo.updatePhoneme(BASE_PHONEME, { label: 'see', updatedAt: nextTime() }),
      'rename a word': async () => rig.repo.updateWord((await wordNamed('cat')).id, { text: 'cats', updatedAt: nextTime() }),
      'add a sound': () =>
        rig.repo.insertSound({ id: randomUUID(), graphemeId: BASE_GRAPHEME, phonemeId: OTHER_PHONEME, audioKey: null, audioType: null, audioFingerprint: null, audioBytes: null, sortOrder: 1, createdAt: nextTime(), updatedAt: nextTime() }),
      'link audio to a sound': () =>
        rig.repo.updateSound(BASE_SOUND, { audioKey: 'graphemes/g/sounds/s/audio.mp3', audioType: 'audio/mpeg', audioFingerprint: 'fp', updatedAt: nextTime() }),
      'link an image to a grapheme': () =>
        rig.repo.updateGrapheme(BASE_GRAPHEME, { imageKey: 'graphemes/g/image.png', imageType: 'image/png', imageFingerprint: 'fp', updatedAt: nextTime() }),
      'delete a sound': async () => {
        const extra: SoundRecord = { id: randomUUID(), graphemeId: BASE_GRAPHEME, phonemeId: OTHER_PHONEME, audioKey: null, audioType: null, audioFingerprint: null, audioBytes: null, sortOrder: 1, createdAt: nextTime(), updatedAt: nextTime() };
        const wasFailing = rig.failAfter.call;
        rig.failAfter.call = null;
        await rig.repo.insertSound(extra);
        before = await snapshot();
        rig.failAfter.call = wasFailing;
        return rig.repo.deleteSound(extra.id);
      },
      'change the segments of a word': async () => rig.repo.updateWord((await wordNamed('cat')).id, { updatedAt: nextTime() }, []),
      'delete a grapheme': () => rig.repo.deleteGrapheme('10000000-0000-4000-8000-000000000004'),
      'delete a phoneme': async () => {
        const phoneme = { id: randomUUID(), languageCode: 'en', label: '/zz/', ipa: null, createdAt: nextTime(), updatedAt: nextTime() };
        const wasFailing = rig.failAfter.call;
        rig.failAfter.call = null;
        await rig.repo.insertPhoneme(phoneme);
        before = await snapshot();
        rig.failAfter.call = wasFailing;
        return rig.repo.deletePhoneme(phoneme.id);
      },
      'delete a word': async () => rig.repo.deleteWord((await wordNamed('cat')).id),
    };

    given('a phonics repository wired to a registry', async () => {
      rig = await factory();
      failed = false;
    });

    then(/^every seeded grapheme and phoneme of "([^"]*)" has a live registry row$/, async (code: string) => {
      const rows = await rig.library.listAssets(code);
      const graphemes = await rig.repo.listGraphemes(code);
      const phonemes = await rig.repo.listPhonemes(code);
      expect(graphemes.length + phonemes.length).toBeGreaterThan(0);
      for (const asset of [...graphemes, ...phonemes]) expect(rows.find((r) => r.id === asset.id)?.retiredAt).toBeNull();
    });

    given(/^the registry will fail after "([^"]*)"$/, async (call: string) => {
      // A word to work on, created before failures are switched on.
      await rig.repo.insertWord(word('cat'), [BASE_SOUND]);
      before = await snapshot();
      rig.failAfter.call = call as RegistryCall;
    });

    when(/^I try to "([^"]*)"$/, async (operation: string) => {
      const run = operations[operation];
      if (!run) throw new Error(`Unknown operation ${operation}`);
      try {
        await run();
      } catch {
        failed = true;
      }
    });

    then('the operation should have failed', () => {
      expect(failed).toBe(true);
    });

    then('the assets and the registry should be unchanged', async () => {
      rig.failAfter.call = null;
      expect(await snapshot()).toBe(before);
    });

    when(/^I create a word "([^"]*)" in "([^"]*)"$/, async (text: string) => {
      await rig.repo.insertWord(word(text), [BASE_SOUND]);
    });
    when(/^I rename the word "([^"]*)" to "([^"]*)"$/, async (text: string, to: string) => {
      await rig.repo.updateWord((await wordNamed(text)).id, { text: to, updatedAt: nextTime() });
    });
    when(/^I link audio to the sound "([^"]*)"$/, async () => {
      await rig.repo.updateSound(BASE_SOUND, { audioKey: 'graphemes/g/sounds/s/audio.mp3', audioType: 'audio/mpeg', audioFingerprint: 'fp-a', updatedAt: nextTime() });
    });
    when(/^I link an image to the grapheme "([^"]*)"$/, async () => {
      await rig.repo.updateGrapheme(BASE_GRAPHEME, { imageKey: 'graphemes/g/image.png', imageType: 'image/png', imageFingerprint: 'fp-i', updatedAt: nextTime() });
    });
    when(/^I add a sound to the grapheme "([^"]*)"$/, async () => {
      await rig.repo.insertSound({ id: randomUUID(), graphemeId: BASE_GRAPHEME, phonemeId: OTHER_PHONEME, audioKey: null, audioType: null, audioFingerprint: null, audioBytes: null, sortOrder: 1, createdAt: nextTime(), updatedAt: nextTime() });
    });
    when(/^I rename the phoneme "([^"]*)" to "([^"]*)"$/, async (_label: string, to: string) => {
      await rig.repo.updatePhoneme(BASE_PHONEME, { label: to, updatedAt: nextTime() });
    });
    when(/^I delete the word "([^"]*)"$/, async (text: string) => {
      await rig.repo.deleteWord((await wordNamed(text)).id);
    });

    then(/^the registry should hold (\d+) live rows? of type "([^"]*)" for "([^"]*)"$/, async (count: string, type: string, code: string) => {
      const live = (await rig.library.listAssets(code)).filter((r) => r.assetType === type && r.retiredAt === null);
      expect(live).toHaveLength(Number(count));
    });

    then(/^every live asset of "([^"]*)" has a live registry row with matching text and fingerprints$/, async (code: string) => {
      const rows = new Map((await rig.library.listAssets(code)).map((r) => [r.id, r]));
      const check = (id: string, facts: { text: string; contentFingerprint: string; audioFingerprint: string | null }): void => {
        const row: LibraryAssetRecord | undefined = rows.get(id);
        expect(row?.retiredAt).toBeNull();
        expect({ text: row?.text, c: row?.contentFingerprint, a: row?.audioFingerprint }).toEqual({
          text: facts.text,
          c: facts.contentFingerprint,
          a: facts.audioFingerprint,
        });
      };
      const graphemes = await rig.repo.listGraphemes(code);
      const sounds = await rig.repo.listSounds(graphemes.map((g) => g.id));
      for (const g of graphemes) check(g.id, graphemeFacts(g, sounds.filter((s) => s.graphemeId === g.id)));
      for (const p of await rig.repo.listPhonemes(code)) check(p.id, phonemeFacts(p));
      const words = await rig.repo.listWords(code);
      const segments = await rig.repo.listSegments(words.map((w) => w.id));
      for (const w of words) check(w.id, wordFacts(w, segments.filter((s) => s.wordId === w.id).map((s) => s.soundId)));
      // The reverse: every live registry row has its asset.
      const assetIds = new Set([...graphemes, ...(await rig.repo.listPhonemes(code)), ...words].map((a) => a.id));
      for (const row of rows.values()) if (row.retiredAt === null) expect(assetIds.has(row.id)).toBe(true);
    });

    let raceFailures: string[] = [];
    when(/^two sounds of the grapheme "([^"]*)" get new audio at the same moment, (\d+) rounds in a row$/, async (_text: string, rounds: string) => {
      const second: SoundRecord = { id: randomUUID(), graphemeId: BASE_GRAPHEME, phonemeId: OTHER_PHONEME, audioKey: null, audioType: null, audioFingerprint: null, audioBytes: null, sortOrder: 1, createdAt: nextTime(), updatedAt: nextTime() };
      await rig.repo.insertSound(second);
      raceFailures = [];
      for (let round = 0; round < Number(rounds); round += 1) {
        const audio = (sound: string) => ({ audioKey: `graphemes/g/sounds/${sound}/audio.mp3`, audioType: 'audio/mpeg', audioFingerprint: `fp-${sound}-${String(round)}`, updatedAt: nextTime() });
        await Promise.all([rig.repo.updateSound(BASE_SOUND, audio('a')), rig.repo.updateSound(second.id, audio('b'))]);
        const grapheme = await rig.repo.findGrapheme(BASE_GRAPHEME);
        const sounds = await rig.repo.listSounds([BASE_GRAPHEME]);
        const row = (await rig.library.listAssets('en')).find((r) => r.id === BASE_GRAPHEME);
        const expected = graphemeFacts(grapheme as NonNullable<typeof grapheme>, sounds);
        if (row === undefined || row.audioFingerprint !== expected.audioFingerprint || row.contentFingerprint !== expected.contentFingerprint) raceFailures.push(`round ${String(round)}`);
      }
    });
    then(/^after every round the registry audio fingerprint of "([^"]*)" equals the one recomputed from its sounds$/, () => {
      expect(raceFailures).toEqual([]);
    });

    then(/^the registry row of the word "([^"]*)" is retired$/, async (text: string) => {
      const row = (await rig.library.listAssets('en')).find((r) => r.assetType === 'word' && r.text === text);
      expect(row?.retiredAt).not.toBeNull();
    });
    then(/^the registry key of the word "([^"]*)" is "([^"]*)"$/, async (text: string, key: string) => {
      const row = (await rig.library.listAssets('en')).find((r) => r.assetType === 'word' && r.text === text);
      expect(row?.key).toBe(key);
    });
  };
