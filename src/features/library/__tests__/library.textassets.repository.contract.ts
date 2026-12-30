import { randomUUID } from 'node:crypto';
import type { StepDefinitions } from 'jest-cucumber';
import type { AssetRegistryWriter } from '@/shared/data/asset-registry';
import type { LibraryRepository, SentenceRecord, TextAssetRepository } from '../library.repository';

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

export type TextKind = 'syllable' | 'sentence';

export interface SyllableRig {
  repo: LibraryRepository;
  failAfter: { call: RegistryCall | null };
  /** Ids the stand-in apps port reports as referenced. */
  referenced: Set<string>;
}

const AT = Date.parse('2026-11-06T00:00:00.000Z');
let tick = 0;
const nextTime = (): Date => new Date(AT + (tick += 1) * 1000);

const base = (languageCode: string, text: string) => ({
  id: randomUUID(),
  languageCode,
  text,
  audioKey: null,
  audioType: null,
  audioFingerprint: null,
  createdAt: nextTime(),
  updatedAt: nextTime(),
});

const outcome = (value: unknown): string | undefined => (typeof value === 'string' ? value : undefined);

/** Typed as a sentence for both kinds; a syllable row simply has no gloss at run time. */
type Row = SentenceRecord;

/** The contract every text asset repository must pass (library.syllables.repository.feature and library.sentences.repository.feature). */
export const textAssetContract =
  (kind: TextKind, factory: () => Promise<SyllableRig>): StepDefinitions =>
  ({ given, when, then }) => {
    const noun = kind;
    const nouns = kind === 'syllable' ? 'syllables' : 'sentences';
    const row = (languageCode: string, text: string): Row =>
      (kind === 'syllable' ? base(languageCode, text) : { ...base(languageCode, text), gloss: null }) as Row;
    const store = (): TextAssetRepository<Row> =>
      (kind === 'syllable' ? rig.repo.syllables : rig.repo.sentences) as unknown as TextAssetRepository<Row>;
    const re = (pattern: string): RegExp => new RegExp(pattern.replaceAll('NOUNS', nouns).replaceAll('NOUN', noun));
    let rig: SyllableRig;
    let result: unknown;
    let failed = false;
    let before = '';
    let deletedId = '';

    const named = async (text: string, languageCode: string): Promise<Row> => {
      const found = (await store().list(languageCode)).find((row) => row.text === text);
      if (!found) throw new Error(`No ${noun} "${text}" in "${languageCode}"`);
      return found;
    };
    const snapshot = async (): Promise<string> =>
      JSON.stringify({ sw: await store().list('sw'), registry: await rig.repo.listAssets('sw') });

    given(`a library repository for ${nouns}`, async () => {
      rig = await factory();
      result = undefined;
      failed = false;
    });

    given(re(String.raw`^the NOUN "([^"]*)" in "([^"]*)"$`), async (text: string, languageCode: string) => {
      expect(outcome(await store().insert(row(languageCode, text)))).toBeUndefined();
    });

    let asked: string[] = [];
    let existing: Set<string> = new Set();

    when(/^I ask which exist of "([^"]*)" in "([^"]*)" and "([^"]*)" in "([^"]*)", with (\d+) unknown ids$/, async (one: string, oneLanguage: string, two: string, twoLanguage: string, unknown: string) => {
      asked = [(await named(one, oneLanguage)).id, (await named(two, twoLanguage)).id];
      existing = await store().findExisting([...Array.from({ length: Number(unknown) }, () => randomUUID()), ...asked]);
    });

    then(/^exactly those \d+ should exist$/, () => {
      expect([...existing].sort()).toEqual([...asked].sort());
    });

    given(re(String.raw`^the apps feature says the NOUN "([^"]*)" in "([^"]*)" is referenced$`), async (text: string, languageCode: string) => {
      rig.referenced.add((await named(text, languageCode)).id);
    });

    given(/^the registry will fail after "([^"]*)"$/, (call: string) => {
      rig.failAfter.call = call as RegistryCall;
    });

    when(re(String.raw`^I insert the NOUN "([^"]*)" in "([^"]*)"$`), async (text: string, languageCode: string) => {
      result = await store().insert(row(languageCode, text));
    });
    when(re(String.raw`^I rename the NOUN "([^"]*)" in "([^"]*)" to "([^"]*)"$`), async (text: string, languageCode: string, to: string) => {
      result = await store().update((await named(text, languageCode)).id, { text: to, updatedAt: nextTime() });
    });
    when(re(String.raw`^I update the NOUN "([^"]*)" in "([^"]*)" with nothing$`), async (text: string, languageCode: string) => {
      result = await store().update((await named(text, languageCode)).id, {});
    });
    when(`I rename an unknown ${noun}`, async () => {
      result = await store().update(randomUUID(), { text: 'x' });
    });
    when(`I delete an unknown ${noun}`, async () => {
      result = await store().delete(randomUUID());
    });
    when(re(String.raw`^I delete the NOUN "([^"]*)" in "([^"]*)"$`), async (text: string, languageCode: string) => {
      const row = await named(text, languageCode);
      deletedId = row.id;
      result = await store().delete(row.id);
    });

    when(/^I try to "([^"]*)"$/, async (operation: string) => {
      before = await snapshot();
      failed = false;
      try {
        if (operation === `create a ${noun}`) await store().insert(row('sw', 'bu'));
        else if (operation === `rename a ${noun}`) await store().update((await named('ba', 'sw')).id, { text: 'be', updatedAt: nextTime() });
        else if (operation === `delete a ${noun}`) await store().delete((await named('ba', 'sw')).id);
        else throw new Error(`Unknown operation ${operation}`);
      } catch {
        failed = true;
      }
    });

    then(re(String.raw`^the write should return the NOUN "([^"]*)"$`), (text: string) => {
      expect(outcome(result)).toBeUndefined();
      expect((result as Row).text).toBe(text);
    });
    then(/^the write should report "([^"]*)"$/, (expected: string) => {
      expect(outcome(result)).toBe(expected);
    });
    then(/^the write should report (\d+) referencing contents?$/, (n: string) => {
      expect(result).toEqual({ referenced: Number(n) });
    });
    then(re(String.raw`^the NOUN "([^"]*)" in "([^"]*)" should have the live registry key "([^"]*)"$`), async (text: string, languageCode: string, key: string) => {
      const row = await rig.repo.findAsset((await named(text, languageCode)).id);
      expect(row?.key).toBe(key);
      expect(row?.retiredAt).toBeNull();
    });
    then(re(String.raw`^the registry text of the NOUN "([^"]*)" in "([^"]*)" should be "([^"]*)"$`), async (text: string, languageCode: string, expected: string) => {
      expect((await rig.repo.findAsset((await named(text, languageCode)).id))?.text).toBe(expected);
    });
    then(/^the registry should hold (\d+) rows? for "([^"]*)"$/, async (n: string, languageCode: string) => {
      expect(await rig.repo.listAssets(languageCode)).toHaveLength(Number(n));
    });
    then(re(String.raw`^the NOUNS of "([^"]*)" should be "([^"]*)"$`), async (languageCode: string, texts: string) => {
      expect((await store().list(languageCode)).map((row) => row.text).join(', ')).toBe(texts);
    });
    then(`the registry row of the deleted ${noun} should be retired`, async () => {
      expect((await rig.repo.findAsset(deletedId))?.retiredAt).not.toBeNull();
    });
    then(re(String.raw`^"([^"]*)" should count (\d+) NOUNS?$`), async (languageCode: string, n: string) => {
      expect(await store().count(languageCode)).toBe(Number(n));
    });
    then('the operation should have failed', () => {
      expect(failed).toBe(true);
    });
    if (kind === 'sentence') {
      when(/^I set the gloss of the sentence "([^"]*)" in "([^"]*)" to "([^"]*)"$/, async (text: string, languageCode: string, gloss: string) => {
        before = JSON.stringify((await rig.repo.findAsset((await named(text, languageCode)).id))?.contentFingerprint);
        result = await store().update((await named(text, languageCode)).id, { gloss: gloss === '' ? null : gloss, updatedAt: nextTime() });
      });
      then(/^the content fingerprint of the sentence "([^"]*)" in "([^"]*)" should have changed$/, async (text: string, languageCode: string) => {
        expect(JSON.stringify((await rig.repo.findAsset((await named(text, languageCode)).id))?.contentFingerprint)).not.toBe(before);
      });
      then(/^the sentence "([^"]*)" in "([^"]*)" should have the gloss "([^"]*)"$/, async (text: string, languageCode: string, gloss: string) => {
        expect(((await named(text, languageCode)) as { gloss: string | null }).gloss ?? '').toBe(gloss);
      });
    }

    then(`the ${nouns} and the registry should be unchanged`, async () => {
      expect(await snapshot()).toBe(before);
    });
  };
