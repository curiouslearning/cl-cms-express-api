import { randomUUID } from 'node:crypto';
import type { StepDefinitions } from 'jest-cucumber';
import type { AssetRegistryWriter } from '@/shared/data/asset-registry';
import type { LibraryRepository, SyllableRecord } from '../library.repository';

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
    retire: (tx, id, at) => after('retire', inner.retire(tx, id, at)),
    deleteByLanguage: (tx, code) => inner.deleteByLanguage(tx, code),
  };
}

export interface SyllableRig {
  repo: LibraryRepository;
  failAfter: { call: RegistryCall | null };
  /** Ids the stand-in apps port reports as referenced. */
  referenced: Set<string>;
}

const AT = Date.parse('2026-11-06T00:00:00.000Z');
let tick = 0;
const nextTime = (): Date => new Date(AT + (tick += 1) * 1000);

const syllable = (languageCode: string, text: string): SyllableRecord => ({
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

/** The contract every syllable repository must pass (library.syllables.repository.feature). */
export const syllablesContract =
  (factory: () => Promise<SyllableRig>): StepDefinitions =>
  ({ given, when, then }) => {
    let rig: SyllableRig;
    let result: unknown;
    let failed = false;
    let before = '';
    let deletedId = '';

    const named = async (text: string, languageCode: string): Promise<SyllableRecord> => {
      const found = (await rig.repo.syllables.list(languageCode)).find((row) => row.text === text);
      if (!found) throw new Error(`No syllable "${text}" in "${languageCode}"`);
      return found;
    };
    const snapshot = async (): Promise<string> =>
      JSON.stringify({ sw: await rig.repo.syllables.list('sw'), registry: await rig.repo.listAssets('sw') });

    given('a library repository for syllables', async () => {
      rig = await factory();
      result = undefined;
      failed = false;
    });

    given(/^the syllable "([^"]*)" in "([^"]*)"$/, async (text: string, languageCode: string) => {
      expect(outcome(await rig.repo.syllables.insert(syllable(languageCode, text)))).toBeUndefined();
    });

    given(/^the apps feature says the syllable "([^"]*)" in "([^"]*)" is referenced$/, async (text: string, languageCode: string) => {
      rig.referenced.add((await named(text, languageCode)).id);
    });

    given(/^the registry will fail after "([^"]*)"$/, (call: string) => {
      rig.failAfter.call = call as RegistryCall;
    });

    when(/^I insert the syllable "([^"]*)" in "([^"]*)"$/, async (text: string, languageCode: string) => {
      result = await rig.repo.syllables.insert(syllable(languageCode, text));
    });
    when(/^I rename the syllable "([^"]*)" in "([^"]*)" to "([^"]*)"$/, async (text: string, languageCode: string, to: string) => {
      result = await rig.repo.syllables.update((await named(text, languageCode)).id, { text: to, updatedAt: nextTime() });
    });
    when(/^I update the syllable "([^"]*)" in "([^"]*)" with nothing$/, async (text: string, languageCode: string) => {
      result = await rig.repo.syllables.update((await named(text, languageCode)).id, {});
    });
    when('I rename an unknown syllable', async () => {
      result = await rig.repo.syllables.update(randomUUID(), { text: 'x' });
    });
    when('I delete an unknown syllable', async () => {
      result = await rig.repo.syllables.delete(randomUUID());
    });
    when(/^I delete the syllable "([^"]*)" in "([^"]*)"$/, async (text: string, languageCode: string) => {
      const row = await named(text, languageCode);
      deletedId = row.id;
      result = await rig.repo.syllables.delete(row.id);
    });

    when(/^I try to "([^"]*)"$/, async (operation: string) => {
      before = await snapshot();
      failed = false;
      try {
        if (operation === 'create a syllable') await rig.repo.syllables.insert(syllable('sw', 'bu'));
        else if (operation === 'rename a syllable') await rig.repo.syllables.update((await named('ba', 'sw')).id, { text: 'be', updatedAt: nextTime() });
        else if (operation === 'delete a syllable') await rig.repo.syllables.delete((await named('ba', 'sw')).id);
        else throw new Error(`Unknown operation ${operation}`);
      } catch {
        failed = true;
      }
    });

    then(/^the write should return the syllable "([^"]*)"$/, (text: string) => {
      expect(outcome(result)).toBeUndefined();
      expect((result as SyllableRecord).text).toBe(text);
    });
    then(/^the write should report "([^"]*)"$/, (expected: string) => {
      expect(outcome(result)).toBe(expected);
    });
    then(/^the write should report (\d+) referencing contents?$/, (n: string) => {
      expect(result).toEqual({ referenced: Number(n) });
    });
    then(/^the syllable "([^"]*)" in "([^"]*)" should have the live registry key "([^"]*)"$/, async (text: string, languageCode: string, key: string) => {
      const row = await rig.repo.findAsset((await named(text, languageCode)).id);
      expect(row?.key).toBe(key);
      expect(row?.retiredAt).toBeNull();
    });
    then(/^the registry text of the syllable "([^"]*)" in "([^"]*)" should be "([^"]*)"$/, async (text: string, languageCode: string, expected: string) => {
      expect((await rig.repo.findAsset((await named(text, languageCode)).id))?.text).toBe(expected);
    });
    then(/^the registry should hold (\d+) rows? for "([^"]*)"$/, async (n: string, languageCode: string) => {
      expect(await rig.repo.listAssets(languageCode)).toHaveLength(Number(n));
    });
    then(/^the syllables of "([^"]*)" should be "([^"]*)"$/, async (languageCode: string, texts: string) => {
      expect((await rig.repo.syllables.list(languageCode)).map((row) => row.text).join(', ')).toBe(texts);
    });
    then('the registry row of the deleted syllable should be retired', async () => {
      expect((await rig.repo.findAsset(deletedId))?.retiredAt).not.toBeNull();
    });
    then(/^"([^"]*)" should count (\d+) syllables?$/, async (languageCode: string, n: string) => {
      expect(await rig.repo.syllables.count(languageCode)).toBe(Number(n));
    });
    then('the operation should have failed', () => {
      expect(failed).toBe(true);
    });
    then('the syllables and the registry should be unchanged', async () => {
      expect(await snapshot()).toBe(before);
    });
  };
