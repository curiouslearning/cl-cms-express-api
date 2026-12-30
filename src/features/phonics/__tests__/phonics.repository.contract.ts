import { randomUUID } from 'node:crypto';
import type { StepDefinitions } from 'jest-cucumber';
import type { GraphemeRecord, PhonemeRecord, PhonicsRepository, SoundRecord, WordRecord } from '../phonics.repository';

export type PhonicsRepositoryFactory = () => Promise<PhonicsRepository>;

const AT = '2026-10-14T00:00:00.000Z';
let tick = 0;
/** Creation times that increase within a scenario, so "creation order" is well defined. */
const nextTime = (): Date => new Date(Date.parse(AT) + (tick += 1) * 1000);

const grapheme = (languageCode: string, text: string): GraphemeRecord => ({
  id: randomUUID(),
  languageCode,
  text,
  notes: '',
  imageKey: null,
  imageType: null,
  imageFingerprint: null,
  imageBytes: null,
  createdAt: nextTime(),
  updatedAt: nextTime(),
});

const phoneme = (languageCode: string, label: string): PhonemeRecord => ({
  id: randomUUID(),
  languageCode,
  label,
  ipa: null,
  createdAt: nextTime(),
  updatedAt: nextTime(),
});

const sound = (graphemeId: string, phonemeId: string, sortOrder: number): SoundRecord => ({
  id: randomUUID(),
  graphemeId,
  phonemeId,
  audioKey: null,
  audioType: null,
  audioFingerprint: null,
  audioBytes: null,
  sortOrder,
  createdAt: nextTime(),
  updatedAt: nextTime(),
});

const word = (languageCode: string, text: string): WordRecord => ({
  id: randomUUID(),
  languageCode,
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

const list = (text: string): string[] => (text === '' ? [] : text.split(', '));

const outcome = (value: unknown): string | undefined => (typeof value === 'string' ? value : undefined);

/** The contract every PhonicsRepository implementation must pass (phonics.repository.feature). */
export const phonicsRepositoryContract =
  (factory: PhonicsRepositoryFactory): StepDefinitions =>
  ({ given, when, then }) => {
    let repo: PhonicsRepository;
    let result: unknown;
    let outcomes: unknown[] = [];

    const graphemeNamed = async (text: string, languageCode: string): Promise<GraphemeRecord> => {
      const found = await repo.findGraphemeByText(languageCode, text);
      if (!found) throw new Error(`No grapheme "${text}" in "${languageCode}"`);
      return found;
    };
    const phonemeNamed = async (label: string, languageCode: string): Promise<PhonemeRecord> => {
      const found = await repo.findPhonemeByLabel(languageCode, label);
      if (!found) throw new Error(`No phoneme "${label}" in "${languageCode}"`);
      return found;
    };
    /** Labels of a grapheme's sounds, in order. */
    const soundLabels = async (graphemeId: string): Promise<string[]> => {
      const sounds = await repo.listSounds([graphemeId]);
      return Promise.all(sounds.map(async (s) => (await repo.findPhoneme(s.phonemeId))?.label ?? '?'));
    };
    const soundNamed = async (label: string, text: string, languageCode: string): Promise<SoundRecord> => {
      const g = await graphemeNamed(text, languageCode);
      const p = await phonemeNamed(label, languageCode);
      const found = (await repo.listSounds([g.id])).find((s) => s.phonemeId === p.id);
      if (!found) throw new Error(`No sound "${label}" on "${text}"`);
      return found;
    };

    given('a phonics repository seeded with the base seed', async () => {
      repo = await factory();
      result = undefined;
      outcomes = [];
    });

    // Which rows exist (Git Issue #57) -----------------------------------------------------------------------------

    let asked: string[] = [];
    let existing: Set<string> = new Set();

    when(
      /^I ask which exist of the grapheme "([^"]*)", its sound "([^"]*)" and the word "([^"]*)" in "([^"]*)", with (\d+) unknown ids of each kind$/,
      async (text: string, label: string, wordText: string, languageCode: string, unknown: string) => {
        const known = [
          { type: 'grapheme' as const, id: (await graphemeNamed(text, languageCode)).id },
          { type: 'sound' as const, id: (await soundNamed(label, text, languageCode)).id },
          { type: 'word' as const, id: (await wordNamed(wordText, languageCode)).id },
        ];
        asked = known.map(({ type, id }) => `${type}:${id}`);
        const others = (['grapheme', 'sound', 'word'] as const).flatMap((type) => Array.from({ length: Number(unknown) }, () => ({ type, id: randomUUID() })));
        existing = await repo.findExisting([...others, ...known]);
      },
    );

    then(/^exactly those \d+ should exist$/, () => {
      expect([...existing].sort()).toEqual([...asked].sort());
    });

    // Lists and counts ---------------------------------------------------------------------------------------------

    then(/^the "([^"]*)" grapheme texts should be "([^"]*)"$/, async (languageCode: string, texts: string) => {
      expect((await repo.listGraphemes(languageCode)).map((g) => g.text).join(', ')).toBe(texts);
    });

    then(/^the "([^"]*)" phoneme labels should be "([^"]*)"$/, async (languageCode: string, labels: string) => {
      expect((await repo.listPhonemes(languageCode)).map((p) => p.label).join(', ')).toBe(labels);
    });

    then(/^the "([^"]*)" phoneme labels should not include "([^"]*)"$/, async (languageCode: string, label: string) => {
      expect((await repo.listPhonemes(languageCode)).map((p) => p.label)).not.toContain(label);
    });

    then(/^"([^"]*)" should count (\d+) phonics items$/, async (languageCode: string, n: string) => {
      expect(await repo.countByLanguage(languageCode)).toBe(Number(n));
    });

    then(/^the grapheme "([^"]*)" in "([^"]*)" should have the sounds "([^"]*)"$/, async (text: string, languageCode: string, labels: string) => {
      expect((await soundLabels((await graphemeNamed(text, languageCode)).id)).join(', ')).toBe(labels);
    });

    then(/^the grapheme "([^"]*)" in "([^"]*)" should have the notes "([^"]*)"$/, async (text: string, languageCode: string, notes: string) => {
      expect((await graphemeNamed(text, languageCode)).notes).toBe(notes);
    });

    then(/^the grapheme "([^"]*)" in "([^"]*)" should not exist$/, async (text: string, languageCode: string) => {
      expect(await repo.findGraphemeByText(languageCode, text)).toBeUndefined();
    });

    // Outcomes -----------------------------------------------------------------------------------------------------

    then(/^the write should report "([^"]*)"$/, (expected: string) => {
      expect(outcome(result)).toBe(expected);
    });

    then(/^the write should return the grapheme "([^"]*)"$/, async (text: string) => {
      expect(outcome(result)).toBeUndefined();
      const row = result as GraphemeRecord;
      expect(row.text).toBe(text);
      expect(row).toEqual(await repo.findGrapheme(row.id));
    });

    then(/^the write should return the grapheme "([^"]*)" with the sounds "([^"]*)"$/, async (text: string, labels: string) => {
      const { grapheme: row, sounds } = result as { grapheme: GraphemeRecord; sounds: SoundRecord[] };
      expect(row.text).toBe(text);
      const names = await Promise.all(sounds.map(async (s) => (await repo.findPhoneme(s.phonemeId))?.label));
      expect(names.join(', ')).toBe(labels);
      for (const s of sounds) expect(await repo.findSound(s.id)).toBeUndefined();
    });

    then(/^the write should return the phoneme "([^"]*)"$/, (label: string) => {
      expect(outcome(result)).toBeUndefined();
      expect((result as PhonemeRecord).label).toBe(label);
    });

    then(/^the write should return the phoneme "([^"]*)" with the IPA "([^"]*)"$/, async (label: string, ipa: string) => {
      const row = result as PhonemeRecord;
      expect({ label: row.label, ipa: row.ipa }).toEqual({ label, ipa });
      expect(await repo.findPhoneme(row.id)).toEqual(row);
    });

    then(/^the write should return the phoneme "([^"]*)" with no IPA$/, async (label: string) => {
      const row = result as PhonemeRecord;
      expect({ label: row.label, ipa: row.ipa }).toEqual({ label, ipa: null });
      expect(await repo.findPhoneme(row.id)).toEqual(row);
    });

    then(/^the write should return a sound of the phoneme "([^"]*)"$/, async (label: string) => {
      expect(outcome(result)).toBeUndefined();
      const row = result as SoundRecord;
      expect((await repo.findPhoneme(row.phonemeId))?.label).toBe(label);
    });

    when(/^two requests insert the grapheme "([^"]*)" in "([^"]*)" at the same time$/, async (text: string, languageCode: string) => {
      outcomes = await Promise.all([repo.insertGrapheme(grapheme(languageCode, text)), repo.insertGrapheme(grapheme(languageCode, text))]);
    });

    then('exactly one insert should succeed', () => {
      expect(outcomes.filter((o) => o !== 'taken')).toHaveLength(1);
    });

    // Graphemes ----------------------------------------------------------------------------------------------------

    when(/^I insert the grapheme "([^"]*)" in "([^"]*)"$/, async (text: string, languageCode: string) => {
      result = await repo.insertGrapheme(grapheme(languageCode, text));
    });

    when(/^I set the notes of the grapheme "([^"]*)" in "([^"]*)" to "([^"]*)"$/, async (text: string, languageCode: string, notes: string) => {
      result = await repo.updateGrapheme((await graphemeNamed(text, languageCode)).id, { notes });
    });

    when(/^I rename the grapheme "([^"]*)" in "([^"]*)" to "([^"]*)"$/, async (text: string, languageCode: string, to: string) => {
      result = await repo.updateGrapheme((await graphemeNamed(text, languageCode)).id, { text: to, updatedAt: nextTime() });
    });

    when(/^I update the grapheme "([^"]*)" in "([^"]*)" with nothing$/, async (text: string, languageCode: string) => {
      result = await repo.updateGrapheme((await graphemeNamed(text, languageCode)).id, {});
    });

    when(/^I rename an unknown grapheme to "([^"]*)"$/, async (to: string) => {
      result = await repo.updateGrapheme(randomUUID(), { text: to });
    });

    when(/^I delete the grapheme "([^"]*)" in "([^"]*)"$/, async (text: string, languageCode: string) => {
      result = await repo.deleteGrapheme((await graphemeNamed(text, languageCode)).id);
    });

    when('I delete an unknown grapheme', async () => {
      result = await repo.deleteGrapheme(randomUUID());
    });

    // Phonemes -----------------------------------------------------------------------------------------------------

    given(/^the phoneme "([^"]*)" in "([^"]*)"$/, async (label: string, languageCode: string) => {
      expect(outcome(await repo.insertPhoneme(phoneme(languageCode, label)))).toBeUndefined();
    });

    when(/^I insert the phoneme "([^"]*)" in "([^"]*)"$/, async (label: string, languageCode: string) => {
      result = await repo.insertPhoneme(phoneme(languageCode, label));
    });

    when(/^I set the IPA of the phoneme "([^"]*)" in "([^"]*)" to "([^"]*)"$/, async (label: string, languageCode: string, ipa: string) => {
      result = await repo.updatePhoneme((await phonemeNamed(label, languageCode)).id, { ipa });
    });

    when(/^I set the IPA of the phoneme "([^"]*)" in "([^"]*)" to nothing$/, async (label: string, languageCode: string) => {
      result = await repo.updatePhoneme((await phonemeNamed(label, languageCode)).id, { ipa: null });
    });

    when(/^I relabel the phoneme "([^"]*)" in "([^"]*)" to "([^"]*)"$/, async (label: string, languageCode: string, to: string) => {
      result = await repo.updatePhoneme((await phonemeNamed(label, languageCode)).id, { label: to });
    });

    when(/^I update the phoneme "([^"]*)" in "([^"]*)" with nothing$/, async (label: string, languageCode: string) => {
      result = await repo.updatePhoneme((await phonemeNamed(label, languageCode)).id, {});
    });

    when(/^I relabel an unknown phoneme to "([^"]*)"$/, async (to: string) => {
      result = await repo.updatePhoneme(randomUUID(), { label: to });
    });

    when(/^I delete the phoneme "([^"]*)" in "([^"]*)"$/, async (label: string, languageCode: string) => {
      result = await repo.deletePhoneme((await phonemeNamed(label, languageCode)).id);
    });

    when('I delete an unknown phoneme', async () => {
      result = await repo.deletePhoneme(randomUUID());
    });

    then(/^the phoneme "([^"]*)" in "([^"]*)" can now be deleted$/, async (label: string, languageCode: string) => {
      expect(outcome(await repo.deletePhoneme((await phonemeNamed(label, languageCode)).id))).toBeUndefined();
    });

    // Sounds -------------------------------------------------------------------------------------------------------

    when(
      /^I add the sound "([^"]*)" to the grapheme "([^"]*)" in "([^"]*)" with sort order (\d+)$/,
      async (label: string, text: string, languageCode: string, order: string) => {
        const g = await graphemeNamed(text, languageCode);
        const p = await phonemeNamed(label, languageCode);
        result = await repo.insertSound(sound(g.id, p.id, Number(order)));
      },
    );

    when(/^I add a sound of an unknown phoneme to the grapheme "([^"]*)" in "([^"]*)"$/, async (text: string, languageCode: string) => {
      result = await repo.insertSound(sound((await graphemeNamed(text, languageCode)).id, randomUUID(), 3));
    });

    when(/^I add the sound "([^"]*)" to an unknown grapheme$/, async (label: string) => {
      result = await repo.insertSound(sound(randomUUID(), (await phonemeNamed(label, 'en')).id, 0));
    });

    when(
      /^I move the sound "([^"]*)" of the grapheme "([^"]*)" in "([^"]*)" to sort order (\d+)$/,
      async (label: string, text: string, languageCode: string, order: string) => {
        result = await repo.updateSound((await soundNamed(label, text, languageCode)).id, { sortOrder: Number(order) });
      },
    );

    when(
      /^I relink the sound "([^"]*)" of the grapheme "([^"]*)" in "([^"]*)" to the phoneme "([^"]*)"$/,
      async (label: string, text: string, languageCode: string, to: string) => {
        const target = await phonemeNamed(to, languageCode);
        result = await repo.updateSound((await soundNamed(label, text, languageCode)).id, { phonemeId: target.id });
      },
    );

    when(
      /^I relink the sound "([^"]*)" of the grapheme "([^"]*)" in "([^"]*)" to an unknown phoneme$/,
      async (label: string, text: string, languageCode: string) => {
        result = await repo.updateSound((await soundNamed(label, text, languageCode)).id, { phonemeId: randomUUID() });
      },
    );

    when(/^I update the sound "([^"]*)" of the grapheme "([^"]*)" in "([^"]*)" with nothing$/, async (label: string, text: string, languageCode: string) => {
      result = await repo.updateSound((await soundNamed(label, text, languageCode)).id, {});
    });

    when(/^I move an unknown sound to sort order (\d+)$/, async (order: string) => {
      result = await repo.updateSound(randomUUID(), { sortOrder: Number(order) });
    });

    when(/^I delete the sound "([^"]*)" of the grapheme "([^"]*)" in "([^"]*)"$/, async (label: string, text: string, languageCode: string) => {
      result = await repo.deleteSound((await soundNamed(label, text, languageCode)).id);
    });

    when('I delete an unknown sound', async () => {
      result = await repo.deleteSound(randomUUID());
    });

    // Words --------------------------------------------------------------------------------------------------------

    /** Sounds named by letters of the base seed ("c, a, t"): the sound of the grapheme with the phoneme of that letter. */
    const letterSounds = async (letters: string, languageCode: string): Promise<string[]> =>
      Promise.all(list(letters).map(async (letter) => (await soundNamed(letter, letter, languageCode)).id));
    const wordNamed = async (text: string, languageCode: string): Promise<WordRecord> => {
      const found = await repo.findWordByText(languageCode, text);
      if (!found) throw new Error(`No word "${text}" in "${languageCode}"`);
      return found;
    };

    given(/^the word "([^"]*)" in "([^"]*)" with the sounds "([^"]*)"$/, async (text: string, languageCode: string, letters: string) => {
      expect(outcome(await repo.insertWord(word(languageCode, text), await letterSounds(letters, languageCode)))).toBeUndefined();
    });

    when(/^I insert the word "([^"]*)" in "([^"]*)" with the sounds "([^"]*)"$/, async (text: string, languageCode: string, letters: string) => {
      result = await repo.insertWord(word(languageCode, text), await letterSounds(letters, languageCode));
    });

    when(/^I insert the word "([^"]*)" in "([^"]*)" with no sounds$/, async (text: string, languageCode: string) => {
      result = await repo.insertWord(word(languageCode, text), []);
    });

    when(
      /^I insert the word "([^"]*)" in "([^"]*)" with the sounds "([^"]*)" and an unknown sound$/,
      async (text: string, languageCode: string, letters: string) => {
        result = await repo.insertWord(word(languageCode, text), [...(await letterSounds(letters, languageCode)), randomUUID()]);
      },
    );

    when(
      /^I replace the segments of the word "([^"]*)" in "([^"]*)" with the sounds "([^"]*)"$/,
      async (text: string, languageCode: string, letters: string) => {
        const target = await wordNamed(text, languageCode);
        result = await repo.updateWord(target.id, { updatedAt: nextTime() }, await letterSounds(letters, languageCode));
      },
    );

    when(
      /^I replace the segments of the word "([^"]*)" in "([^"]*)" with the sounds "([^"]*)" and an unknown sound$/,
      async (text: string, languageCode: string, letters: string) => {
        const target = await wordNamed(text, languageCode);
        result = await repo.updateWord(target.id, {}, [...(await letterSounds(letters, languageCode)), randomUUID()]);
      },
    );

    when(/^I rename the word "([^"]*)" in "([^"]*)" to "([^"]*)"$/, async (text: string, languageCode: string, to: string) => {
      result = await repo.updateWord((await wordNamed(text, languageCode)).id, { text: to });
    });

    when(/^I update the word "([^"]*)" in "([^"]*)" with nothing$/, async (text: string, languageCode: string) => {
      result = await repo.updateWord((await wordNamed(text, languageCode)).id, {});
    });

    when(/^I rename an unknown word to "([^"]*)"$/, async (to: string) => {
      result = await repo.updateWord(randomUUID(), { text: to });
    });

    when(
      /^I insert the word "([^"]*)" in "([^"]*)" with the gloss "([^"]*)" and the tags "([^"]*)"$/,
      async (text: string, languageCode: string, gloss: string, tags: string) => {
        result = await repo.insertWord({ ...word(languageCode, text), gloss, tags: list(tags) }, []);
      },
    );

    when(
      /^I update the word "([^"]*)" in "([^"]*)" with the gloss "([^"]*)" and the tags "([^"]*)"$/,
      async (text: string, languageCode: string, gloss: string, tags: string) => {
        result = await repo.updateWord((await wordNamed(text, languageCode)).id, { gloss: gloss === '' ? null : gloss, tags: list(tags) });
      },
    );

    then(
      /^the word "([^"]*)" in "([^"]*)" should have the gloss "([^"]*)" and the tags "([^"]*)"$/,
      async (text: string, languageCode: string, gloss: string, tags: string) => {
        const row = await wordNamed(text, languageCode);
        expect({ gloss: row.gloss ?? '', tags: row.tags }).toEqual({ gloss, tags: tags === '' ? null : list(tags) });
      },
    );

    // Fingerprints (spec 019 T003): written in the same statement as the key, cleared with it.
    when(
      /^I attach the file "([^"]*)" with the fingerprint "([^"]*)" to the (word|sound|grapheme image) "([^"]*)" in "([^"]*)"$/,
      async (key: string, fingerprint: string, kind: string, name: string, languageCode: string) => {
        const at = nextTime();
        if (kind === 'word') {
          result = await repo.updateWord((await wordNamed(name, languageCode)).id, { audioKey: key, audioType: 'audio/mpeg', audioFingerprint: fingerprint, updatedAt: at });
        } else if (kind === 'sound') {
          result = await repo.updateSound((await soundNamed(name, name, languageCode)).id, { audioKey: key, audioType: 'audio/mpeg', audioFingerprint: fingerprint, updatedAt: at });
        } else {
          result = await repo.updateGrapheme((await graphemeNamed(name, languageCode)).id, { imageKey: key, imageType: 'image/png', imageFingerprint: fingerprint, updatedAt: at });
        }
      },
    );

    when(
      /^I clear the file of the (word|sound|grapheme image) "([^"]*)" in "([^"]*)"$/,
      async (kind: string, name: string, languageCode: string) => {
        const at = nextTime();
        if (kind === 'word') {
          result = await repo.updateWord((await wordNamed(name, languageCode)).id, { audioKey: null, audioType: null, audioFingerprint: null, audioBytes: null, updatedAt: at });
        } else if (kind === 'sound') {
          result = await repo.updateSound((await soundNamed(name, name, languageCode)).id, { audioKey: null, audioType: null, audioFingerprint: null, audioBytes: null, updatedAt: at });
        } else {
          result = await repo.updateGrapheme((await graphemeNamed(name, languageCode)).id, { imageKey: null, imageType: null, imageFingerprint: null, imageBytes: null, updatedAt: at });
        }
      },
    );

    then(
      /^the (word|sound|grapheme image) "([^"]*)" in "([^"]*)" should have the key "([^"]*)" and the fingerprint "([^"]*)"$/,
      async (kind: string, name: string, languageCode: string, key: string, fingerprint: string) => {
        const row =
          kind === 'word'
            ? await wordNamed(name, languageCode)
            : kind === 'sound'
              ? await soundNamed(name, name, languageCode)
              : await graphemeNamed(name, languageCode);
        const stored =
          'imageKey' in row
            ? { key: row.imageKey, fingerprint: row.imageFingerprint }
            : { key: row.audioKey, fingerprint: row.audioFingerprint };
        expect(stored).toEqual({ key: key === '' ? null : key, fingerprint: fingerprint === '' ? null : fingerprint });
      },
    );

    when(/^I delete the word "([^"]*)" in "([^"]*)"$/, async (text: string, languageCode: string) => {
      result = await repo.deleteWord((await wordNamed(text, languageCode)).id);
    });

    when('I delete an unknown word', async () => {
      result = await repo.deleteWord(randomUUID());
    });

    then(/^the write should return the word "([^"]*)"$/, async (text: string) => {
      expect(outcome(result)).toBeUndefined();
      const row = result as WordRecord;
      expect(row.text).toBe(text);
      expect(await repo.findWord(row.id)).toEqual(row);
    });

    then(/^the write should return the deleted word "([^"]*)"$/, async (text: string) => {
      const row = result as WordRecord;
      expect(row.text).toBe(text);
      expect(await repo.findWord(row.id)).toBeUndefined();
      expect(await repo.listSegments([row.id])).toEqual([]);
    });

    then(/^the word "([^"]*)" in "([^"]*)" should have the segments "([^"]*)"$/, async (text: string, languageCode: string, letters: string) => {
      const target = await wordNamed(text, languageCode);
      const segments = await repo.listSegments([target.id]);
      expect(segments.map((segment) => segment.position)).toEqual(segments.map((_, i) => i));
      const labels = await Promise.all(
        segments.map(async (segment) => {
          const s = await repo.findSound(segment.soundId);
          return s ? (await repo.findPhoneme(s.phonemeId))?.label : '?';
        }),
      );
      expect(labels.join(', ')).toBe(letters);
    });

    then(/^the "([^"]*)" word texts should be "([^"]*)"$/, async (languageCode: string, texts: string) => {
      expect((await repo.listWords(languageCode)).map((w) => w.text).join(', ')).toBe(texts);
    });

    when(
      /^a word "([^"]*)" in "([^"]*)" with the sounds "([^"]*)" is inserted while the sound "([^"]*)" of the grapheme "([^"]*)" is deleted$/,
      async (text: string, languageCode: string, letters: string, label: string, graphemeText: string) => {
        const soundIds = await letterSounds(letters, languageCode);
        const doomed = await soundNamed(label, graphemeText, languageCode);
        outcomes = await Promise.all([repo.insertWord(word(languageCode, text), soundIds), repo.deleteSound(doomed.id)]);
      },
    );

    then('either the word or the delete should have been refused', async () => {
      const [inserted, deleted] = outcomes;
      const wordRefused = inserted === 'missing';
      const deleteRefused = deleted === 'in-use';
      expect(wordRefused !== deleteRefused).toBe(true);
      if (deleteRefused) {
        const segments = await repo.listSegments([(inserted as WordRecord).id]);
        for (const segment of segments) expect(await repo.findSound(segment.soundId)).toBeDefined();
      }
    });
  };
