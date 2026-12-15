import { autoBindSteps, loadFeature, type StepDefinitions } from 'jest-cucumber';
import { ConflictError } from '@/shared/http/errors';
import { captureError, expectErrorNamed } from '@test/support/service-steps';
import { featurePath } from '@test/support/test-app';
import { SeedLanguageFromTemplate, templateTags, type SeedResult } from '../seed-language-from-template';

interface Lang {
  status: string;
  words: Map<string, { tags: string[]; gloss: string }>;
  sentences: Map<string, string>;
}

const steps: StepDefinitions = ({ given, when, then, and }) => {
  let languages: Map<string, Lang>;
  let log: string[];
  let result: SeedResult;
  let thrown: unknown;
  let retireAfterWords = false;
  let failingWord: string | undefined;

  const lang = (code: string): Lang => {
    const found = languages.get(code);
    if (!found) throw new Error(`no language ${code}`);
    return found;
  };

  const workflow = (): SeedLanguageFromTemplate => {
    const base = new SeedLanguageFromTemplate({
      language: (code) => Promise.resolve(languages.get(code) && { status: lang(code).status }),
      words: {
        list: (code) => Promise.resolve([...(languages.get(code)?.words ?? [])].map(([text, w]) => ({ text, tags: w.tags }))),
        create: ({ languageCode, text, gloss, tags }) => {
          const target = lang(languageCode);
          if (failingWord === text) return Promise.reject(new ConflictError(`Word "${text}" is locked by something else`));
          if (target.words.has(text)) return Promise.resolve('taken');
          target.words.set(text, { tags, gloss });
          if (retireAfterWords) target.status = 'retired';
          return Promise.resolve('created');
        },
      },
      sentences: {
        list: (code) => Promise.resolve([...(languages.get(code)?.sentences.keys() ?? [])].map((text) => ({ text }))),
        create: ({ languageCode, text, gloss }) => {
          const target = lang(languageCode);
          if (target.sentences.has(text)) return Promise.resolve('taken');
          target.sentences.set(text, gloss);
          return Promise.resolve('created');
        },
      },
    });
    // Record the steps in the order the workflow calls them.
    for (const step of ['assertTargetInSetup', 'copyWords', 'copySentences'] as const) {
      const original = base[step].bind(base) as (...args: string[]) => Promise<unknown>;
      (base as unknown as Record<string, unknown>)[step] = (...args: string[]) => {
        log.push(step);
        return original(...args);
      };
    }
    return base;
  };

  const tagsOf = (list: string): string[] => (list === '' ? [] : list.split(','));

  given(/^the language "(.*)" is active with the words "(.*)" tagged "(.*)", "(.*)" tagged "(.*)" and the sentences "(.*)", "(.*)"$/,
    (code: string, w1: string, t1: string, w2: string, t2: string, s1: string, s2: string) => {
      languages = new Map();
      log = [];
      retireAfterWords = false;
      failingWord = undefined;
      languages.set(code, {
        status: 'active',
        words: new Map([[w1, { tags: tagsOf(t1), gloss: '' }], [w2, { tags: tagsOf(t2), gloss: '' }]]),
        sentences: new Map([[s1, ''], [s2, '']]),
      });
    });
  and(/^the language "(.*)" is (draft|active) with nothing$/, (code: string, status: string) => {
    languages.set(code, { status, words: new Map(), sentences: new Map() });
  });
  given(/^the language "(.*)" already has the word "(.*)" and the sentence "(.*)"$/, (code: string, word: string, sentence: string) => {
    lang(code).words.set(word, { tags: [], gloss: 'mine' });
    lang(code).sentences.set(sentence, 'mine');
  });
  given(/^the language "(.*)" also has the word "full" with 20 tags and the word "again" tagged "template"$/, (code: string) => {
    lang(code).words.set('full', { tags: Array.from({ length: 20 }, (_, i) => `t${String(i)}`), gloss: '' });
    lang(code).words.set('again', { tags: ['template'], gloss: '' });
  });

  given(/^the target "(.*)" is retired by someone else once the words are copied$/, () => {
    retireAfterWords = true;
  });
  given(/^creating the word "(.*)" fails with an unrelated conflict$/, (word: string) => {
    failingWord = word;
  });
  then(/^"(.*)" should hold no sentences$/, (code: string) => {
    expect(lang(code).sentences.size).toBe(0);
  });

  when(/^I seed "(.*)" from "(.*)"$/, async (to: string, from: string) => {
    result = await workflow().run(from, to);
  });
  when(/^I try to seed "(.*)" from "(.*)"$/, async (to: string, from: string) => {
    thrown = await captureError(() => workflow().run(from, to));
  });

  then(/^the result should be (\d+) words and (\d+) sentences$/, (words: string, sentences: string) => {
    expect(result).toEqual({ words: Number(words), sentences: Number(sentences) });
  });
  and(/^the steps should have run in the order "(.*)"$/, (order: string) => {
    expect(log.join(', ')).toBe(order);
  });
  and(/^the words of "(.*)" should be "(.*)"$/, (code: string, expected: string) => {
    const text = [...lang(code).words].map(([word, w]) => `${word}[${w.tags.join(',')}]`).join(', ');
    expect(text).toBe(expected);
  });
  and(/^the word "(.*)" of "(.*)" should have the gloss "(.*)"$/, (word: string, code: string, gloss: string) => {
    expect(lang(code).words.get(word)?.gloss).toBe(gloss);
  });
  and(/^the sentences of "(.*)" should be "(.*)" with the gloss equal to the text$/, (code: string, expected: string) => {
    expect([...lang(code).sentences.keys()].join(', ')).toBe(expected);
    for (const [text, gloss] of lang(code).sentences) expect(gloss).toBe(text);
  });
  then(/^a "(.*)" should be raised with '(.*)'$/, (name: string, message: string) => {
    expectErrorNamed(thrown, name);
    expect((thrown as Error).message).toBe(message);
  });
  then('no copy step should have run', () => {
    expect(log.filter((step) => step !== 'assertTargetInSetup')).toEqual([]);
  });
  then(/^the tags of the word "(.*)" of "(.*)" should be 20 and not include "template"$/, (word: string, code: string) => {
    const tags = lang(code).words.get(word)?.tags ?? [];
    expect(tags).toHaveLength(20);
    expect(tags).not.toContain('template');
    expect(templateTags(tags)).toHaveLength(20);
  });
  and(/^the tags of the word "(.*)" of "(.*)" should be "(.*)"$/, (word: string, code: string, expected: string) => {
    expect(lang(code).words.get(word)?.tags.join(',')).toBe(expected);
  });
};

autoBindSteps([loadFeature(featurePath(__dirname, 'seed-language-from-template.service.feature'))], [steps]);
