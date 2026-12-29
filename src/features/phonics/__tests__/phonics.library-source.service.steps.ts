import { autoBindSteps, loadFeature, type StepDefinitions } from 'jest-cucumber';
import { featurePath } from '@test/support/test-app';
import { baseSoundId } from '../phonics.fixtures';
import { phonicsLibrarySource, type LibrarySourceItem, type PhonicsLibrarySource } from '../phonics.library-source';
import type { PhonicsRepository, WordRecord } from '../phonics.repository';
import { createMockPhonicsRepository } from '../phonics.repository.mock';

const LANGUAGE_LISTS = ['listGraphemes', 'listPhonemes', 'listWords'] as const;

const steps: StepDefinitions = ({ given, when, then }) => {
  let source: PhonicsLibrarySource;
  let items: LibrarySourceItem[];
  let lists: string[];

  given(/^the seeded letters of "en", and the words "(.*)" of two sounds and "(.*)" of none$/, async (first: string, second: string) => {
    const repository = createMockPhonicsRepository();
    const at = new Date('2026-12-29T10:00:00.000Z');
    const word = (text: string): WordRecord => ({
      id: `word-${text}`, languageCode: 'en', text, gloss: null, tags: null, audioKey: null, audioType: null, audioFingerprint: null, audioBytes: null, createdAt: at, updatedAt: at,
    });
    await repository.insertWord(word(first), [baseSoundId('a'), baseSoundId('b')]);
    await repository.insertWord(word(second), []);
    lists = [];
    const counted: PhonicsRepository = { ...repository };
    for (const name of LANGUAGE_LISTS) {
      const read = repository[name] as (code: string) => Promise<never>;
      counted[name] = (code: string) => {
        lists.push(name);
        return read(code);
      };
    }
    source = phonicsLibrarySource(counted);
    items = await source.list('en');
    lists = [];
  });

  when(/^I read the (.*) "(.*)" alone$/, async (type: string, text: string) => {
    const item = items.find(({ asset }) => asset.type === type && asset.text === text);
    expect(item).toBeDefined();
    expect(await source.find(item?.asset.id ?? '')).toEqual(item);
  });

  then(/^every asset of "en", read alone, should equal its item in the list$/, async () => {
    expect(new Set(items.map(({ asset }) => asset.type)).size).toBe(3);
    expect(await Promise.all(items.map(({ asset }) => source.find(asset.id)))).toEqual(items);
  });
  then(/^the lists read should be "(.*)"$/, (expected: string) => {
    expect(lists.join(', ')).toBe(expected);
  });
  then(/^the asset "(.*)" should not be found$/, async (id: string) => {
    expect(await source.find(id)).toBeUndefined();
  });
};

autoBindSteps([loadFeature(featurePath(__dirname, 'phonics.library-source.service.feature'))], [steps]);
