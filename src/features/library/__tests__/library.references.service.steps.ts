import { randomUUID } from 'node:crypto';
import { autoBindSteps, loadFeature, type StepDefinitions } from 'jest-cucumber';
import { featurePath } from '@test/support/test-app';
import { baseKeyOf } from '../library.keys';
import {
  createLibraryReferenceResolver,
  defineForm,
  type GraphemeLookup,
  type ReferenceResolver,
  type Resolution,
  type TextAssetLookup,
} from '../mcp/library.references';

type Counts = { graphemes: number; phonemes: number; syllables: number; sentences: number };
const zero = (): Counts => ({ graphemes: 0, phonemes: 0, syllables: 0, sentences: 0 });

const steps: StepDefinitions = ({ given, when, then }) => {
  let graphemes: GraphemeLookup[];
  let phonemes: { id: string; label: string }[];
  let syllables: TextAssetLookup[];
  let sentences: TextAssetLookup[];
  let counts: Counts;
  let resolver: ReferenceResolver;
  let results: Resolution[];
  let small: Counts;

  const graphemeBy = (text: string): GraphemeLookup => {
    const found = graphemes.find((g) => g.text === text);
    if (!found) throw new Error(`no grapheme ${text}`);
    return found;
  };
  const phonemeBy = (label: string): { id: string; label: string } => {
    const found = phonemes.find((p) => p.label === label);
    if (!found) throw new Error(`no phoneme ${label}`);
    return found;
  };
  const soundOf = (graphemeText: string, label: string): string => {
    const found = graphemeBy(graphemeText).sounds.find((s) => s.phoneme.label === label);
    if (!found) throw new Error(`no sound ${graphemeText}/${label}`);
    return found.id;
  };

  given(/^a language "(.*)" with the graphemes and phonemes:$/, (_language: string, rows: Record<string, string>[]) => {
    phonemes = [];
    graphemes = rows.map((row) => ({
      id: randomUUID(),
      text: row['grapheme'] ?? '',
      sounds: (row['sounds'] ?? '')
        .split(',')
        .map((label) => label.trim())
        .filter((label) => label !== '')
        .map((label) => {
          let phoneme = phonemes.find((p) => p.label === label);
          if (!phoneme) {
            phoneme = { id: randomUUID(), label };
            phonemes.push(phoneme);
          }
          return { id: randomUUID(), phoneme };
        }),
    }));
  });

  given(/^the syllables "(.*)" and "(.*)" and the sentences "(.*)" and "(.*)"$/, (s1: string, s2: string, t1: string, t2: string) => {
    const make = (type: 'syllable' | 'sentence', text: string): TextAssetLookup => ({ id: randomUUID(), key: baseKeyOf('sw', type, text), text });
    syllables = [make('syllable', s1), make('syllable', s2)];
    sentences = [make('sentence', t1), make('sentence', t2)];
    counts = zero();
    resolver = createLibraryReferenceResolver({
      graphemes: () => {
        counts.graphemes += 1;
        return Promise.resolve(graphemes);
      },
      phonemes: () => {
        counts.phonemes += 1;
        return Promise.resolve(phonemes);
      },
      syllables: () => {
        counts.syllables += 1;
        return Promise.resolve(syllables);
      },
      sentences: () => {
        counts.sentences += 1;
        return Promise.resolve(sentences);
      },
    });
  });

  /** The value a Gherkin phrase stands for. */
  const valueOf = (phrase: string): unknown => {
    let m = /^the sound id of "(.*)"$/.exec(phrase);
    if (m) return graphemeBy(m[1] ?? '').sounds[0]?.id;
    m = /^the grapheme id of "(.*)"$/.exec(phrase);
    if (m) return graphemeBy(m[1] ?? '').id;
    m = /^the grapheme text "(.*)"$/.exec(phrase);
    if (m) return m[1];
    m = /^the pair with the grapheme id of "(.*)" and the phoneme id of "(.*)"$/.exec(phrase);
    if (m) return { grapheme: graphemeBy(m[1] ?? '').id, phoneme: phonemeBy(m[2] ?? '').id };
    m = /^the pair (\{.*\})$/.exec(phrase);
    if (m) return JSON.parse(m[1] ?? '{}') as unknown;
    m = /^the value (\d+)$/.exec(phrase);
    if (m) return Number(m[1]);
    m = /^the made-up value "(.*)"$/.exec(phrase);
    if (m) return m[1];
    m = /^the phoneme label "(.*)"$/.exec(phrase);
    if (m) return m[1];
    m = /^the phoneme id of "(.*)"$/.exec(phrase);
    if (m) return phonemeBy(m[1] ?? '').id;
    throw new Error(`unknown phrase ${phrase}`);
  };

  const resolveOne = async (slot: string, value: unknown): Promise<void> => {
    counts = zero();
    results = await resolver.resolveAll('sw', [{ slot, value }]);
  };

  when(/^I resolve the word segment (.*)$/, (phrase: string) => resolveOne('word.segment', valueOf(phrase)));
  when(/^I resolve the grapheme sound (.*)$/, (phrase: string) => resolveOne('grapheme.sound', valueOf(phrase)));
  when(/^I resolve the (syllable|sentence) (id of|key|text) "(.*)"$/, async (type: string, how: string, text: string) => {
    const list = type === 'syllable' ? syllables : sentences;
    const asset = list.find((a) => a.text === text);
    const value = how === 'id of' ? asset?.id : how === 'key' ? text : text;
    await resolveOne(`${type}.asset`, value);
  });

  const mixed = (n: number): unknown[] =>
    Array.from({ length: n }, (_, i) => {
      const grapheme = graphemeBy(i % 2 === 0 ? 'a' : 'b');
      return [grapheme.sounds[0]?.id, grapheme.id, grapheme.text, { grapheme: grapheme.text }][i % 4];
    });

  when(/^I resolve (\d+) word segments of mixed forms$/, async (n: string) => {
    counts = zero();
    results = await resolver.resolveAll('sw', mixed(Number(n)).map((value) => ({ slot: 'word.segment', value })));
    expect(results.every((r) => r.kind === 'resolved')).toBe(true);
  });
  when('I count the lookups', () => {
    small = { ...counts };
  });
  when(/^I resolve a batch of (\d+) phoneme labels as grapheme sounds$/, async (n: string) => {
    counts = zero();
    results = await resolver.resolveAll('sw', Array.from({ length: Number(n) }, (_, i) => ({ slot: 'grapheme.sound', value: i % 2 === 0 ? 'θ' : 'ð' })));
    expect(results.every((r) => r.kind === 'resolved')).toBe(true);
  });

  given(/^a made-up form "(.*)" registered for word segments that reads the graphemes$/, (name: string) => {
    resolver.register(
      'word.segment',
      defineForm({
        name,
        kind: 'graphemes',
        accepts: (value) => typeof value === 'string' && value.startsWith('initial:'),
        resolve: (value, data) => {
          const grapheme = data.find((g) => g.text === String(value).slice('initial:'.length));
          const sound = grapheme?.sounds[0];
          return sound ? { kind: 'resolved', id: sound.id } : undefined;
        },
      }),
    );
  });

  then(/^it should resolve to the sound of "(.*)" with the phoneme "(.*)"$/, (grapheme: string, phoneme: string) => {
    expect(results[0]).toEqual({ kind: 'resolved', id: soundOf(grapheme, phoneme) });
  });
  then(/^it should resolve to the phoneme "(.*)"$/, (label: string) => {
    expect(results[0]).toEqual({ kind: 'resolved', id: phonemeBy(label).id });
  });
  then(/^it should resolve to the (syllable|sentence) "(.*)"$/, (type: string, text: string) => {
    const asset = (type === 'syllable' ? syllables : sentences).find((a) => a.text === text);
    expect(results[0]).toEqual({ kind: 'resolved', id: asset?.id });
  });
  then(/^it should be ambiguous between the phonemes "(.*)"$/, (labels: string) => {
    expect(results[0]).toEqual({ kind: 'ambiguous', candidates: labels.split(', ') });
  });
  then(/^it should not resolve, saying "(.*)"$/, (text: string) => {
    const result = results[0];
    expect(result?.kind).toBe('unresolved');
    expect(result?.kind === 'unresolved' ? result.reason : '').toContain(text);
  });

  then('the lookups of the large batch should equal those of the small one', () => {
    expect(counts).toEqual(small);
  });
  then('the graphemes should have been fetched once for each batch', () => {
    expect(counts.graphemes).toBe(1);
  });
  then('the phonemes should not have been fetched', () => {
    expect(counts.phonemes).toBe(0);
  });
  then('the phonemes should have been fetched once and the graphemes not at all', () => {
    expect(counts.phonemes).toBe(1);
    expect(counts.graphemes).toBe(0);
  });
};

autoBindSteps([loadFeature(featurePath(__dirname, 'library.references.service.feature'))], [steps]);
