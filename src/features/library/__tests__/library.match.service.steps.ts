import { autoBindSteps, loadFeature, type StepDefinitions } from 'jest-cucumber';
import type { AssetType } from '@/shared/data/asset-registry';
import { featurePath } from '@test/support/test-app';
import { matchReferencesByKey, type ReferenceMatch, type SoundRow } from '../library.match';
import { createMockRegistry } from '../library.registry';

const AT = new Date('2026-12-22T00:00:00.000Z');
const UNKNOWN = '99999999-0000-4000-8000-000000000001';

const steps: StepDefinitions = ({ given, when, then }) => {
  let registry: ReturnType<typeof createMockRegistry>;
  let sounds: SoundRow[];
  let ids: Map<string, string>;
  let matched: Map<string, ReferenceMatch>;
  let n = 0;
  let soundReads = 0;

  beforeEach(() => {
    registry = createMockRegistry();
    sounds = [];
    ids = new Map([['unknown', UNKNOWN]]);
    n = 0;
    soundReads = 0;
  });

  const nextId = (): string => {
    n += 1;
    return `55000000-0000-4000-8000-${String(n).padStart(12, '0')}`;
  };
  const idOf = (alias: string): string => {
    const id = ids.get(alias);
    if (id === undefined) throw new Error(`No item "${alias}"`);
    return id;
  };
  /** "word cat, sound a-a" → references. */
  const refsOf = (list: string): { type: string; id: string }[] =>
    list.split(', ').map((item) => {
      const [type = '', alias = ''] = item.split(' ');
      return { type, id: idOf(alias) };
    });
  const matchOf = (item: string): ReferenceMatch | undefined => {
    const [ref] = refsOf(item);
    return matched.get(`${ref?.type ?? ''}:${ref?.id ?? ''}`);
  };

  given(/^the (grapheme|phoneme|word|syllable|sentence) "(.*)" in "(.*)" as "(.*)"$/, async (type: AssetType, text: string, languageCode: string, alias: string) => {
    const id = nextId();
    await registry.writer.register({ undo: [] }, { id, languageCode, type, text, contentFingerprint: 'f', audioFingerprint: null, at: AT });
    ids.set(alias, id);
  });

  given(/^"(.*)" is reworded to "(.*)"$/, (alias: string, text: string) =>
    registry.writer.touch({ undo: [] }, idOf(alias), { text, contentFingerprint: 'g', audioFingerprint: null, at: AT }),
  );

  given(/^"(.*)" is deleted$/, (alias: string) => registry.writer.retire({ undo: [] }, idOf(alias), AT));

  given(/^the sound "(.*)" of "(.*)" with "(.*)"$/, (alias: string, letter: string, phoneme: string) => {
    const id = nextId();
    sounds.push({ id, graphemeId: idOf(letter), phonemeId: idOf(phoneme) });
    ids.set(alias, id);
  });

  when(/^I match "(.*)" from "(.*)" to "(.*)"$/, async (list: string, from: string, to: string) => {
    const match = matchReferencesByKey(registry.repository, {
      ofGraphemes: (graphemeIds) => {
        soundReads += 1;
        return Promise.resolve(sounds.filter((s) => graphemeIds.includes(s.graphemeId)));
      },
    });
    matched = await match(from, to, refsOf(list) as Parameters<typeof match>[2]);
  });

  then(/^"(.*)" should match "(.*)"$/, (item: string, target: string) => {
    expect(matchOf(item)).toEqual({ id: idOf(target) });
  });

  then(/^"(.*)" should be missing with the label "(.*)"$/, (item: string, label: string) => {
    expect(matchOf(item)).toEqual({ missing: true, label });
  });

  then(/^the sounds should have been read (\d+) times$/, (times: string) => {
    expect(soundReads).toBe(Number(times));
  });

  then(/^"(.*)" should be missing with no label$/, (item: string) => {
    expect(matchOf(item)).toEqual({ missing: true, label: null });
  });
};

autoBindSteps([loadFeature(featurePath(__dirname, 'library.match.service.feature'))], [steps]);
