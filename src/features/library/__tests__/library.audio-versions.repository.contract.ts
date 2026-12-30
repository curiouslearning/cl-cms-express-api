import type { StepDefinitions } from 'jest-cucumber';
import type { UnitOfWork } from '@/shared/data/unit-of-work';
import type { AudioVersionRecord, AudioVersionsRepository, NewAudioVersion } from '../library.audio-versions.repository';
import { mediaDraftSlot } from '../library.media-drafts.repository';

export interface AudioVersionsRig {
  repo: AudioVersionsRepository;
  unitOfWork: UnitOfWork;
}

const AT = new Date('2026-12-28T09:00:00.000Z');

const versionOf = (name: string, assetType: string, assetId: string, soundId: string | null): NewAudioVersion => ({
  id: `v-${name}`,
  assetId,
  assetType,
  soundId,
  slot: mediaDraftSlot(assetId, 'audio', soundId),
  languageCode: 'en',
  objectKey: `${assetType}s/${assetId}/audio/${name}.mp3`,
  contentType: 'audio/mpeg',
  fingerprint: `fp-${name}`,
  bytes: 64,
  note: `note ${name}`,
  uploadedAt: AT,
  uploadedBy: 'ed@example.org',
  createdAt: AT,
});

/** The contract every audio version repository must pass (library.audio-versions.repository.feature). */
export const audioVersionsContract =
  (factory: () => Promise<AudioVersionsRig>): StepDefinitions =>
  ({ given, when, then }) => {
    let rig: AudioVersionsRig;
    const record = (version: NewAudioVersion): Promise<AudioVersionRecord> => rig.unitOfWork.run((unit) => rig.repo.record(version, unit));

    given('an empty audio version repository', async () => {
      rig = await factory();
    });

    when(/^the recordings? "([^"]*)" of the sound "([^"]*)" of the grapheme "([^"]*)" (?:is|are) recorded$/, async (names: string, sound: string, grapheme: string) => {
      for (const name of names.split(', ')) await record(versionOf(name, 'grapheme', grapheme, sound));
    });
    when(/^the recording "([^"]*)" of the word "([^"]*)" is recorded$/, async (name: string, word: string) => {
      await record(versionOf(name, 'word', word, null));
    });
    when(/^the recording "([^"]*)" of the word "([^"]*)" is recorded in a unit that then fails$/, async (name: string, word: string) => {
      await expect(
        rig.unitOfWork.run(async (unit) => {
          await rig.repo.record(versionOf(name, 'word', word, null), unit);
          throw new Error('a later step of the unit failed');
        }),
      ).rejects.toThrow('a later step of the unit failed');
    });
    when(/^the recordings "([^"]*)" and "([^"]*)" of the word "([^"]*)" are recorded at the same time$/, async (first: string, second: string, word: string) => {
      await Promise.all([record(versionOf(first, 'word', word, null)), record(versionOf(second, 'word', word, null))]);
    });

    then(/^the versions of "([^"]*)" should be "([^"]*)"$/, async (asset: string, expected: string) => {
      const rows = await rig.repo.listFor(asset);
      expect(rows.map((row) => `${row.soundId ?? '-'} ${String(row.version)} ${row.id.slice(2)}`).join(', ')).toBe(expected);
    });
    then(/^the versions of the language "([^"]*)" should be "([^"]*)"$/, async (languageCode: string, expected: string) => {
      expect((await rig.repo.listByLanguage(languageCode)).map((row) => row.id.slice(2)).sort().join(', ')).toBe(expected);
    });
    then(/^the word "([^"]*)" should have the version numbers "([^"]*)"$/, async (word: string, expected: string) => {
      expect((await rig.repo.listFor(word)).map((row) => row.version).join(', ')).toBe(expected);
    });
    then(/^"([^"]*)" should have no version$/, async (asset: string) => {
      expect(await rig.repo.listFor(asset)).toEqual([]);
    });
    then(/^the version of the recording "([^"]*)" should be found with its file, note, uploader and time$/, async (name: string) => {
      expect(await rig.repo.find(`v-${name}`)).toEqual({ ...versionOf(name, 'word', 'w1', null), version: 1 });
    });
    then('an unknown version should not be found', async () => {
      expect(await rig.repo.find('v-none')).toBeUndefined();
    });
  };
