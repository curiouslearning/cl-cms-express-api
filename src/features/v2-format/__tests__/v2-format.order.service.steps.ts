import { autoBindSteps, loadFeature, type StepDefinitions } from 'jest-cucumber';
import { featurePath } from '@test/support/test-app';
import { compareIndexLanguages, createV2Validator, type V2Index, type V2IndexLanguage } from '..';

/** "ee:E\u0301we\u0301" → code `ee`, englishName `Éwé` written with combining accents. */
const language = (pair: string): V2IndexLanguage => {
  const at = pair.indexOf(':');
  const englishName = pair
    .slice(at + 1)
    .replaceAll(/\\u([0-9a-fA-F]{4})/g, (_match, hex: string) => String.fromCharCode(Number.parseInt(hex, 16)));
  return { code: pair.slice(0, at), name: englishName, nativeName: englishName, englishName, script: 'Latin', direction: 'ltr', appCount: 1 };
};

const languages = (text: string): V2IndexLanguage[] => text.split(', ').map((pair) => language(pair.trim()));

const steps: StepDefinitions = ({ given, when, then, and }) => {
  let listed: V2IndexLanguage[] = [];
  let results: V2IndexLanguage[][] = [];

  given(/^the index languages "(.*)"$/, (text: string) => {
    listed = languages(text);
  });

  when('they are sorted with the order rule, from that order, reversed and rotated', () => {
    const rotated = [...listed.slice(1), ...listed.slice(0, 1)];
    results = [[...listed], [...listed].reverse(), rotated].map((list) => list.sort(compareIndexLanguages));
  });

  then(/^every result should be "(.*)"$/, (expected: string) => {
    expect(results).toHaveLength(3);
    for (const result of results) expect(result.map((item) => item.code)).toEqual(expected.split(', '));
  });

  then(/^the order rule should put "(.*)" before "(.*)"$/, (first: string, second: string) => {
    expect(compareIndexLanguages(language(first), language(second))).toBeLessThan(0);
    expect(compareIndexLanguages(language(second), language(first))).toBeGreaterThan(0);
  });

  then(/^the order rule should find "(.*)" and "(.*)" equal$/, (first: string, second: string) => {
    expect(compareIndexLanguages(language(first), language(second))).toBe(0);
    expect(compareIndexLanguages(language(second), language(first))).toBe(0);
  });

  then(/^the runtime should provide the "(.*)" collation$/, (locale: string) => {
    expect(Intl.Collator.supportedLocalesOf([locale])).toEqual([locale]);
  });

  and('an index listing them in that order should be valid', () => {
    const [sorted = []] = results;
    const index: V2Index = { schemaVersion: 2, revision: 1, publishedAt: '2026-11-23T09:00:00Z', languages: sorted };
    expect(createV2Validator().index(index)).toEqual({ valid: true, value: index });
  });
};

autoBindSteps([loadFeature(featurePath(__dirname, 'v2-format.order.service.feature'))], [steps]);
