import { autoBindSteps, loadFeature, type StepDefinitions } from 'jest-cucumber';
import { featurePath } from '@test/support/test-app';
import type { AssetType } from '@/shared/data/asset-registry';
import { baseKeyOf, candidateKey, slugOf } from '../library.keys';

const steps: StepDefinitions = ({ then }) => {
  then(/^the slug of "(.*)" should be "(.*)"$/, (text: string, slug: string) => {
    expect(slugOf(text)).toBe(slug);
  });

  then(/^the slug of (\d+) repeated "(.*)" should be (\d+) (characters|code points) long$/, (count: string, unit: string, length: string) => {
    expect(Array.from(slugOf(unit.repeat(Number(count)))).length).toBe(Number(length));
  });

  then(/^the base key of "(.*)" "(.*)" "(.*)" should be "(.*)"$/, (language: string, type: string, text: string, key: string) => {
    expect(baseKeyOf(language, type as AssetType, text)).toBe(key);
  });

  then(/^the keys of a "(.*)" in "(.*)" with the text "(.*)" should be "(.*)"$/, (type: string, language: string, text: string, keys: string) => {
    const base = baseKeyOf(language, type as AssetType, text);
    expect([1, 2, 3].map((attempt) => candidateKey(base, attempt)).join(', ')).toBe(keys);
  });

  then(/^the candidate keys of "(.*)" should be "(.*)"$/, (base: string, keys: string) => {
    expect([1, 2, 3].map((attempt) => candidateKey(base, attempt)).join(', ')).toBe(keys);
  });
};

autoBindSteps([loadFeature(featurePath(__dirname, 'library.keys.service.feature'))], [steps]);
