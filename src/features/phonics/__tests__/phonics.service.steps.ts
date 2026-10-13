import { autoBindSteps, loadFeature, type StepDefinitions } from 'jest-cucumber';
import { captureError, expectErrorNamed } from '@test/support/service-steps';
import { featurePath } from '@test/support/test-app';
import type { PhonicsRepository } from '../phonics.repository';
import { createMockPhonicsRepository } from '../phonics.repository.mock';
import { createPhonicsService, type PhonicsService } from '../phonics.service';

const LANGUAGES = new Set(['en', 'fr']);

const steps: StepDefinitions = ({ given, when, then }) => {
  let repository: PhonicsRepository;
  let service: PhonicsService;
  let clock: Date;
  let ids: string[];
  let result: unknown;
  let thrown: unknown;

  const build = (): void => {
    service = createPhonicsService({
      repository,
      languageExists: (code) => Promise.resolve(LANGUAGES.has(code)),
      now: () => clock,
      generateId: () => {
        const id = ids.shift();
        if (!id) throw new Error('No more ids');
        return id;
      },
    });
  };

  beforeEach(() => {
    repository = createMockPhonicsRepository();
    clock = new Date();
    ids = [];
    result = undefined;
    thrown = undefined;
    build();
  });

  const phoneme = async (label: string, languageCode: string) => {
    const found = await repository.findPhonemeByLabel(languageCode, label);
    if (!found) throw new Error(`No phoneme ${label}`);
    return found;
  };

  given(/^the clock reads "(.*)"$/, (iso: string) => {
    clock = new Date(iso);
  });

  given(/^new ids are (.*)$/, (list: string) => {
    ids = [...list.matchAll(/"([^"]+)"/g)].map((match) => match[1] ?? '');
  });

  when(/^I create the phoneme "([^"]*)" in "([^"]*)"$/, async (label: string, languageCode: string) => {
    result = await service.createPhoneme({ languageCode, label });
  });

  when(/^I try to create the phoneme "([^"]*)" in "([^"]*)"$/, async (label: string, languageCode: string) => {
    thrown = await captureError(() => service.createPhoneme({ languageCode, label }));
  });

  when(/^I update the phoneme "([^"]*)" in "([^"]*)" with nothing$/, async (label: string, languageCode: string) => {
    result = await service.updatePhoneme((await phoneme(label, languageCode)).id, {});
  });

  then(/^the result should match (.*)$/, (json: string) => {
    expect(result).toMatchObject(JSON.parse(json) as object);
  });

  then(/^a "(.*)" should be raised$/, (name: string) => {
    expectErrorNamed(thrown, name);
  });

  then(/^"([^"]*)" should have (\d+) phonemes$/, async (languageCode: string, n: string) => {
    expect(await repository.listPhonemes(languageCode)).toHaveLength(Number(n));
  });

  then(
    /^the stored phoneme "([^"]*)" in "([^"]*)" should have been created and updated at "(.*)"$/,
    async (label: string, languageCode: string, iso: string) => {
      const row = await phoneme(label, languageCode);
      expect([row.createdAt.toISOString(), row.updatedAt.toISOString()]).toEqual([iso, iso]);
    },
  );
};

autoBindSteps([loadFeature(featurePath(__dirname, 'phonics.service.feature'))], [steps]);
