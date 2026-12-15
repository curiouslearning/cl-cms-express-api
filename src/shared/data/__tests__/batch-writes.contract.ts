import { randomUUID } from 'node:crypto';
import type { StepDefinitions } from 'jest-cucumber';
import type { AssetRegistryWriter } from '../asset-registry';
import type { GraphemeRecord, PhonemeRecord, PhonicsRepository, SoundRecord, WordRecord } from '@/features/phonics';
import type { LibraryRepository, SentenceRecord, SyllableRecord } from '@/features/library';
import { BatchError, UnitBusyError, type UnitHandle, type UnitOfWork } from '../unit-of-work';

/** What the contract needs from a data source: the repositories, the unit of work and a registry writer. */
export interface BatchRig {
  phonics: PhonicsRepository;
  library: LibraryRepository;
  unitOfWork: UnitOfWork;
  registry: AssetRegistryWriter<UnitHandle>;
}

const AT = new Date('2026-11-09T00:00:00.000Z');
type Json = Record<string, unknown>;
const LANGUAGE = 'en';

interface Counts {
  phonemes: number;
  graphemes: number;
  sounds: number;
  words: number;
  segments: number;
  syllables: number;
  sentences: number;
}

/** The batch writes of batch-writes.repository.feature, for any data source. */
export const batchWritesContract =
  (factory: () => Promise<BatchRig>): StepDefinitions =>
  ({ given, when, then }) => {
    let rig: BatchRig;
    /** Name (`phoneme:ʃ`, `sound:sh/ʃ`, ...) to the id of the row a step created. */
    let ids = new Map<string, string>();
    let baseline: Counts;
    let registryBefore = '';
    let outcome: { committed: boolean; error?: unknown } | undefined;
    let ownTableViolations: string[] = [];
    let concurrent: { committed: boolean }[] = [];

    const counts = async (): Promise<Counts> => {
      const graphemes = await rig.phonics.listGraphemes(LANGUAGE);
      const words = await rig.phonics.listWords(LANGUAGE);
      return {
        phonemes: (await rig.phonics.listPhonemes(LANGUAGE)).length,
        graphemes: graphemes.length,
        sounds: (await rig.phonics.listSounds(graphemes.map((g) => g.id))).length,
        words: words.length,
        segments: (await rig.phonics.listSegments(words.map((w) => w.id))).length,
        syllables: (await rig.library.syllables.list(LANGUAGE)).length,
        sentences: (await rig.library.sentences.list(LANGUAGE)).length,
      };
    };
    const registryJson = async (): Promise<string> => JSON.stringify(await rig.library.listAssets(LANGUAGE));
    const id = (kind: string, name: string): string => {
      const found = ids.get(`${kind}:${name}`);
      if (!found) throw new Error(`No ${kind} named "${name}" in this scenario`);
      return found;
    };
    const language = (item: Json): string => (item['language'] as string | undefined) ?? LANGUAGE;
    const base = { createdAt: AT, updatedAt: AT };

    /** Applies one `write` of the table to the unit; remembers the ids of created rows. */
    const apply = async (unit: UnitHandle, write: string, items: Json[]): Promise<void> => {
      const missing = (item: Json, flag: string, kind: string): string => (item[flag] === true ? randomUUID() : id(kind, item[kind] as string));
      switch (write) {
        case 'insertPhonemes': {
          const rows = items.map((i): PhonemeRecord => ({ id: randomUUID(), languageCode: language(i), label: i['label'] as string, ipa: (i['ipa'] as string | undefined) ?? null, ...base }));
          await rig.phonics.insertPhonemes(rows, unit);
          for (const r of rows) ids.set(`phoneme:${r.label}`, r.id);
          return;
        }
        case 'updatePhonemes':
          return rig.phonics.updatePhonemes(
            items.map((i) => ({ id: missing(i, 'missingPhoneme', 'phoneme'), patch: { ...(i['label'] === undefined ? {} : { label: i['label'] as string }), ...(i['ipa'] === undefined ? {} : { ipa: i['ipa'] as string }), updatedAt: AT } })),
            unit,
          );
        case 'insertGraphemes': {
          const rows = items.map((i): GraphemeRecord => ({ id: randomUUID(), languageCode: language(i), text: i['text'] as string, notes: (i['notes'] as string | undefined) ?? '', imageKey: null, imageType: null, imageFingerprint: null, imageBytes: null, ...base }));
          await rig.phonics.insertGraphemes(rows, unit);
          for (const r of rows) ids.set(`grapheme:${r.text}`, r.id);
          return;
        }
        case 'updateGraphemes':
          return rig.phonics.updateGraphemes(
            items.map((i) => ({ id: missing(i, 'missingGrapheme', 'grapheme'), patch: { ...(i['text'] === undefined ? {} : { text: i['text'] as string }), ...(i['notes'] === undefined ? {} : { notes: i['notes'] as string }), updatedAt: AT } })),
            unit,
          );
        case 'insertGraphemeSounds': {
          const rows = items.map((i, n): SoundRecord => ({
            id: randomUUID(),
            graphemeId: id('grapheme', i['grapheme'] as string),
            phonemeId: i['missingPhoneme'] === true ? randomUUID() : id('phoneme', i['phoneme'] as string),
            audioKey: null, audioType: null, audioFingerprint: null, audioBytes: null, sortOrder: n, ...base,
          }));
          await rig.phonics.insertGraphemeSounds(rows, unit);
          items.forEach((i, n) => {
            if (i['phoneme'] !== undefined) ids.set(`sound:${i['grapheme'] as string}/${i['phoneme'] as string}`, (rows[n] as SoundRecord).id);
          });
          return;
        }
        case 'insertWords': {
          const rows = items.map((i): WordRecord => ({ id: randomUUID(), languageCode: language(i), text: i['text'] as string, gloss: null, tags: null, audioKey: null, audioType: null, audioFingerprint: null, audioBytes: null, ...base }));
          await rig.phonics.insertWords(rows, unit);
          for (const r of rows) ids.set(`word:${r.text}`, r.id);
          return;
        }
        case 'updateWords':
          return rig.phonics.updateWords(
            items.map((i) => ({ id: missing(i, 'missingWord', 'word'), patch: { ...(i['text'] === undefined ? {} : { text: i['text'] as string }), ...(i['gloss'] === undefined ? {} : { gloss: i['gloss'] as string }), ...(i['tags'] === undefined ? {} : { tags: i['tags'] as string[] }), updatedAt: AT } })),
            unit,
          );
        case 'insertWordSegments':
          return rig.phonics.insertWordSegments(
            items.map((i) => ({
              wordId: missing(i, 'missingWord', 'word'),
              soundIds: (i['sounds'] as string[]).map((s) => (s === 'missing' ? randomUUID() : id('sound', s))),
            })),
            unit,
          );
        case 'insertSyllables': {
          const rows = items.map((i): SyllableRecord => ({ id: randomUUID(), languageCode: language(i), text: i['text'] as string, audioKey: null, audioType: null, audioFingerprint: null, audioBytes: null, ...base }));
          await rig.library.syllables.insertMany(rows, unit);
          for (const r of rows) ids.set(`syllable:${r.text}`, r.id);
          return;
        }
        case 'updateSyllables':
          await rig.library.syllables.updateMany(items.map((i) => ({ id: missing(i, 'missingSyllable', 'syllable'), patch: { ...(i['text'] === undefined ? {} : { text: i['text'] as string }), updatedAt: AT } })), unit);
          for (const i of items) if (i['text'] !== undefined && i['syllable'] !== undefined) ids.set(`syllable:${i['text'] as string}`, id('syllable', i['syllable'] as string));
          return;
        case 'insertSentences': {
          const rows = items.map((i): SentenceRecord => ({ id: randomUUID(), languageCode: language(i), text: i['text'] as string, gloss: null, audioKey: null, audioType: null, audioFingerprint: null, audioBytes: null, ...base }));
          await rig.library.sentences.insertMany(rows, unit);
          for (const r of rows) ids.set(`sentence:${r.text}`, r.id);
          return;
        }
        case 'updateSentences':
          await rig.library.sentences.updateMany(items.map((i) => ({ id: missing(i, 'missingSentence', 'sentence'), patch: { ...(i['gloss'] === undefined ? {} : { gloss: i['gloss'] as string }), updatedAt: AT } })), unit);
          return;
        default:
          throw new Error(`Unknown batch write ${write}`);
      }
    };

    /** Which tables a write may change (by count), for the own-table check; updates change none by count. */
    const OWN: Record<string, (keyof Counts)[]> = {
      insertPhonemes: ['phonemes'], updatePhonemes: [], insertGraphemes: ['graphemes'], updateGraphemes: [],
      insertGraphemeSounds: ['sounds'], insertWords: ['words'], updateWords: [], insertWordSegments: ['segments'],
      insertSyllables: ['syllables'], updateSyllables: [], insertSentences: ['sentences'], updateSentences: [],
    };

    const parse = (rows: { write: string; items: string }[]): { write: string; items: Json[] }[] =>
      rows.map((row) => ({ write: row.write, items: JSON.parse(row.items) as Json[] }));

    const runUnit = async (writes: { write: string; items: Json[] }[], then: 'commit' | 'fail', extra?: (unit: UnitHandle) => Promise<void>): Promise<void> => {
      baseline = await counts();
      registryBefore = await registryJson();
      outcome = undefined;
      try {
        await rig.unitOfWork.run(async (unit) => {
          for (const w of writes) await apply(unit, w.write, w.items);
          if (extra) await extra(unit);
          if (then === 'fail') throw new Error('the unit fails on purpose');
        });
        outcome = { committed: true };
      } catch (error: unknown) {
        outcome = { committed: false, error };
      }
    };

    given('a repository rig for batch writes', async () => {
      rig = await factory();
      ids = new Map();
      outcome = undefined;
      ownTableViolations = [];
      concurrent = [];
    });

    given('the batch rows "ʃ" phoneme, "sh" grapheme, "shoe" word, "ba" syllable and "a b" sentence exist', async () => {
      await rig.unitOfWork.run(async (unit) => {
        await apply(unit, 'insertPhonemes', [{ label: 'ʃ' }]);
        await apply(unit, 'insertGraphemes', [{ text: 'sh' }]);
        await apply(unit, 'insertGraphemeSounds', [{ grapheme: 'sh', phoneme: 'ʃ' }]);
        await apply(unit, 'insertWords', [{ text: 'shoe' }]);
        await apply(unit, 'insertWordSegments', [{ word: 'shoe', sounds: ['sh/ʃ'] }]);
        await apply(unit, 'insertSyllables', [{ text: 'ba' }]);
        await apply(unit, 'insertSentences', [{ text: 'a b' }]);
      });
    });

    when(/^I commit each of these batch writes in a unit of its own$/, async (table: { write: string; items: string }[]) => {
      ownTableViolations = [];
      baseline = await counts();
      for (const w of parse(table)) {
        const before = await counts();
        const registry = await registryJson();
        await rig.unitOfWork.run((unit) => apply(unit, w.write, w.items));
        const after = await counts();
        for (const key of Object.keys(before) as (keyof Counts)[]) {
          const expectedChange = OWN[w.write]?.includes(key) ?? false;
          if (!expectedChange && after[key] !== before[key]) ownTableViolations.push(`${w.write} changed ${key}`);
        }
        if ((await registryJson()) !== registry) ownTableViolations.push(`${w.write} changed the registry`);
      }
    });
    then('every write changed only its own table', () => {
      expect(ownTableViolations).toEqual([]);
    });

    // The baseline of "N more" is taken when the scenario's first write starts; scenario 1 starts at an unchanged library.
    when(/^I run a unit that commits these batch writes$/, async (table: { write: string; items: string }[]) => runUnit(parse(table), 'commit'));
    when(/^I run a unit that fails after these batch writes$/, async (table: { write: string; items: string }[]) => runUnit(parse(table), 'fail'));

    when(/^I run a unit that registers the new rows in the registry and (commits|then fails)$/, async (how: string) => {
      const writes = [{ write: 'insertPhonemes', items: [{ label: 'ʃ' }, { label: 'ʒ' }] as Json[] }];
      await runUnit(writes, how === 'commits' ? 'commit' : 'fail', async (unit) => {
        for (const label of ['ʃ', 'ʒ']) {
          await rig.registry.register(unit, { id: id('phoneme', label), languageCode: LANGUAGE, type: 'phoneme', text: label, contentFingerprint: `fp-${label}`, audioFingerprint: null, at: AT });
        }
      });
    });
    when(/^I create a phoneme "(.*)" through the single-row repository method$/, async (label: string) => {
      baseline = await counts();
      registryBefore = await registryJson();
      await rig.phonics.insertPhoneme({ id: randomUUID(), languageCode: LANGUAGE, label, ipa: null, ...base });
    });

    when(/^two units each insert (\d+) graphemes of their own at the same time$/, async (n: string) => {
      baseline = await counts();
      const unitOf = (tag: string) =>
        rig.unitOfWork
          .run(
            (unit) =>
              apply(unit, 'insertGraphemes', Array.from({ length: Number(n) }, (_v, i) => ({ text: `${tag}${String(i)}` }))).then(() => undefined),
            { language: LANGUAGE },
          )
          .then(() => ({ committed: true }));
      concurrent = await Promise.all([unitOf('p'), unitOf('q')]);
    });
    then('both units committed', () => {
      expect(concurrent).toEqual([{ committed: true }, { committed: true }]);
    });

    when(/^I add a grapheme "(.*)" with no sounds and a sound of "(.*)" with sortOrder (\d+)$/, async (bare: string, text: string, order: string) => {
      await rig.unitOfWork.run(async (unit) => {
        await apply(unit, 'insertGraphemes', [{ text: bare }]);
        await apply(unit, 'insertPhonemes', [{ label: 'ʒ' }]);
        const row: SoundRecord = { id: randomUUID(), graphemeId: id('grapheme', text), phonemeId: id('phoneme', 'ʒ'), audioKey: null, audioType: null, audioFingerprint: null, audioBytes: null, sortOrder: Number(order), ...base };
        await rig.phonics.insertGraphemeSounds([row], unit);
      });
    });
    then(/^the next sound orders in a unit are (\d+) for "(.*)" and none for "(.*)"$/, async (n: string, withSounds: string, none: string) => {
      const next = await rig.unitOfWork.run((unit) => rig.phonics.nextSoundOrders([id('grapheme', withSounds), id('grapheme', none)], unit));
      expect(next.get(id('grapheme', withSounds))).toBe(Number(n));
      expect(next.has(id('grapheme', none))).toBe(false);
    });

    when('I lock the batch rows and an unknown id in a unit', async () => {
      baseline = await counts();
      await runUnit([], 'commit', async (unit) => {
        const unknown = randomUUID();
        await rig.phonics.lockAssets('phoneme', [id('phoneme', 'ʃ'), unknown], unit);
        await rig.phonics.lockAssets('grapheme', [id('grapheme', 'sh'), unknown], unit);
        await rig.phonics.lockAssets('word', [id('word', 'shoe'), unknown], unit);
        await rig.library.syllables.lockMany([id('syllable', 'ba'), unknown], unit);
        await rig.library.sentences.lockMany([id('sentence', 'a b'), unknown], unit);
        await rig.phonics.lockAssets('word', [], unit);
      });
    });
    let busyOutcome: unknown;
    let thirdRan = false;
    /**
     * A first unit takes the language lock, with `try` (as the upsert does) or `wait`, and holds it; a second unit asks
     * for it with `try`. Postgres refuses it at once either way, and so must the mock (CLT-163).
     */
    const holdThenTry = async (firstLock: 'wait' | 'try'): Promise<void> => {
      let release!: () => void;
      const first = rig.unitOfWork.run(() => new Promise<void>((resolve) => (release = resolve)), { language: LANGUAGE, lock: firstLock });
      // The first unit has its lock once its transaction has run its first statement.
      await new Promise((done) => setTimeout(done, 300));
      const second = rig.unitOfWork.run(() => Promise.resolve('ran'), { language: LANGUAGE, lock: 'try' }).catch((error: unknown) => error);
      // A second unit that queues instead of being refused shows as "still waiting" (and runs once the first has ended).
      let timer: NodeJS.Timeout | undefined;
      const stillWaiting = new Promise((done) => {
        timer = setTimeout(() => {
          done('still waiting');
        }, 1000);
      });
      busyOutcome = await Promise.race([second, stillWaiting]);
      clearTimeout(timer);
      release();
      await first;
      await second;
      thirdRan = await rig.unitOfWork.run(() => Promise.resolve(true), { language: LANGUAGE, lock: 'try' });
    };
    when('one unit holds the language lock and a second unit asks for it without waiting', () => holdThenTry('try'));
    when('a unit that waited for the language lock holds it and a second unit asks for it without waiting', () => holdThenTry('wait'));
    then('the second unit was refused as busy', () => {
      expect(busyOutcome).toBeInstanceOf(UnitBusyError);
    });
    then('a third unit that asks for the lock without waiting runs once the first has ended', () => {
      expect(thirdRan).toBe(true);
    });
    then('the unit committed', () => {
      expect(outcome).toEqual({ committed: true });
    });
    then('the unit was rolled back', () => {
      expect(outcome?.committed).toBe(false);
    });
    then(/^the unit was rolled back with a batch error at item (\d+) because "(.*)"$/, (index: string, reason: string) => {
      expect(outcome?.committed).toBe(false);
      expect(outcome?.error).toBeInstanceOf(BatchError);
      expect(outcome?.error).toMatchObject({ index: Number(index), reason });
    });

    then(/^the language "(.*)" has (\d+) more phonemes, (\d+) more graphemes, (\d+) words?, (\d+) syllables? and (\d+) sentences?$/, async (_code: string, p: string, g: string, w: string, sy: string, se: string) => {
      const now = await counts();
      expect({ phonemes: now.phonemes - baseline.phonemes, graphemes: now.graphemes - baseline.graphemes, words: now.words - baseline.words, syllables: now.syllables - baseline.syllables, sentences: now.sentences - baseline.sentences }).toEqual({
        phonemes: Number(p), graphemes: Number(g), words: Number(w), syllables: Number(sy), sentences: Number(se),
      });
    });
    then(/^the registry still has (\d+) rows in "(.*)"$/, async (n: string) => {
      expect((await rig.library.listAssets(LANGUAGE)).length).toBe(Number(n));
    });
    then(/^the registry has (\d+) more rows? in "(.*)"$/, async (n: string) => {
      const after = (await rig.library.listAssets(LANGUAGE)).length;
      expect(after - (JSON.parse(registryBefore) as unknown[]).length).toBe(Number(n));
    });

    then(/^the word "(.*)" has (\d+) segments$/, async (text: string, n: string) => {
      expect((await rig.phonics.listSegments([id('word', text)])).length).toBe(Number(n));
    });
    then(/^the phoneme "(.*)" has ipa "(.*)"$/, async (label: string, ipa: string) => {
      expect((await rig.phonics.findPhoneme(id('phoneme', label)))?.ipa).toBe(ipa);
    });
    then(/^the grapheme "(.*)" has notes "(.*)"$/, async (text: string, notes: string) => {
      expect((await rig.phonics.findGrapheme(id('grapheme', text)))?.notes).toBe(notes);
    });
    then(/^the word "(.*)" has gloss "(.*)"$/, async (text: string, gloss: string) => {
      expect((await rig.phonics.findWord(id('word', text)))?.gloss).toBe(gloss);
    });
    then(/^the syllable "(.*)" exists$/, async (text: string) => {
      expect((await rig.library.syllables.list(LANGUAGE)).some((s) => s.text === text)).toBe(true);
    });
    then(/^the sentence "(.*)" has gloss "(.*)"$/, async (text: string, gloss: string) => {
      expect((await rig.library.sentences.list(LANGUAGE)).find((s) => s.text === text)?.gloss).toBe(gloss);
    });
  };
