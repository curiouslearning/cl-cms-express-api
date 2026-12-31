import { autoBindSteps, loadFeature, type StepDefinitions } from 'jest-cucumber';
import { featurePath } from '@test/support/test-app';
import { createMockRegistry } from '../library.registry';
import { mockLibraryReferenceLocker, projectLibraryReferences, type LibraryProjected } from '../library.projection';

const MISSING = '99999999-0000-4000-8000-000000000001';

const steps: StepDefinitions = ({ given, when, then }) => {
  let registry: ReturnType<typeof createMockRegistry>;
  let ids: Map<string, string>;
  let projected: Map<string, LibraryProjected>;
  let locked: Set<string>;
  let n = 0;
  /** Each lookup of missing ids: the kind and how many ids it asked for. */
  let lookups: string[];

  beforeEach(() => {
    registry = createMockRegistry();
    lookups = [];
    for (const [kind, store] of [['syllable', registry.repository.syllables], ['sentence', registry.repository.sentences]] as const) {
      const findExisting = store.findExisting;
      store.findExisting = (wanted) => {
        lookups.push(`${kind} ${String(wanted.length)}`);
        return findExisting(wanted);
      };
      const find = store.find as (id: string) => Promise<never>;
      store.find = (id) => {
        lookups.push(`${kind} by id`);
        return find(id);
      };
    }
    ids = new Map([['missing', MISSING]]);
    n = 0;
  });

  const add = async (kind: string, text: string, languageCode: string, recorded: boolean): Promise<void> => {
    n += 1;
    const id = `50000000-0000-4000-8000-${String(n).padStart(12, '0')}`;
    const at = new Date('2026-12-17T00:00:00Z');
    const base = { id, languageCode, text, audioKey: null, audioType: null, audioFingerprint: null, audioBytes: null, createdAt: at, updatedAt: at };
    const store = kind === 'syllable' ? registry.repository.syllables : registry.repository.sentences;
    const row = kind === 'syllable' ? await registry.repository.syllables.insert(base) : await registry.repository.sentences.insert({ ...base, gloss: null });
    if (typeof row === 'string') throw new Error(`could not add ${text}: ${row}`);
    if (recorded) await store.update(id, { audioKey: `${kind}s/${id}/audio.mp3`, audioType: 'audio/mpeg', audioFingerprint: 'f', audioBytes: 1 });
    ids.set(text, id);
  };
  const fill = (text: string): string => text.replace(/\{\{([^}]+)\}\}/g, (_all, name: string) => ids.get(name) ?? name);
  /** "syllable ka, sentence The cat sat." → targets. */
  const targetsOf = (list: string): { type: string; id: string }[] =>
    list === ''
      ? []
      : list.split(', ').map((item) => {
          const [type = '', ...rest] = item.split(' ');
          return { type, id: ids.get(rest.join(' ')) ?? '' };
        });
  const keyOf = (item: string): string => {
    const [target] = targetsOf(item);
    return `${target?.type ?? ''}:${target?.id ?? ''}`;
  };

  given(/^the (syllable|sentence) "(.*)" in "(.*)" (with|without) a recording$/, (kind: string, text: string, language: string, recording: string) =>
    add(kind, text, language, recording === 'with'),
  );

  when(/^I project "(.*)" in "(.*)" with the base "(.*)"$/, async (list: string, language: string, base: string) => {
    projected = await projectLibraryReferences(registry.repository, language, targetsOf(list) as { type: 'syllable' | 'sentence'; id: string }[], base);
  });

  when(/^I lock "(.*)"$/, async (list: string) => {
    locked = await mockLibraryReferenceLocker(registry.repository)(targetsOf(list));
  });

  then(/^"(.*)" should project to (.*)$/, (item: string, json: string) => {
    expect(projected.get(keyOf(item))).toEqual({ projection: JSON.parse(fill(json)) as unknown });
  });

  then(/^"(.*)" should be "(.*)"$/, (item: string, problem: string) => {
    expect(projected.get(keyOf(item))).toEqual({ problem });
  });

  then(/^the ids looked up should be "(.*)"$/, (list: string) => {
    expect([...lookups].sort()).toEqual(list.split(', ').sort());
  });

  then('the projection should be empty', () => {
    expect(projected.size).toBe(0);
  });

  then(/^the locked keys should be "(.*)"$/, (list: string) => {
    expect([...locked].sort()).toEqual(list.split(', ').map(keyOf).sort());
  });
};

autoBindSteps([loadFeature(featurePath(__dirname, 'library.projection.service.feature'))], [steps]);
