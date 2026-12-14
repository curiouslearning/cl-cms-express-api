import { autoBindSteps, loadFeature, type StepDefinitions } from 'jest-cucumber';
import { featurePath } from '@test/support/test-app';
import { reverseHostLocale } from '@test/support/host-locale';
import { languagesFixtures } from '../languages.fixtures';
import { createMockLanguagesRepository } from '../languages.repository.mock';

const steps: StepDefinitions = ({ given, when, then }) => {
  let restore: () => void = () => undefined;
  let codes: string[] = [];

  afterEach(() => {
    restore();
  });

  given('the host compares text in reverse', () => {
    ({ restore } = reverseHostLocale());
  });

  when(/^I list the languages "([^"]*)"$/, async (list: string) => {
    const [template] = languagesFixtures();
    if (!template) throw new Error('No language fixture');
    const seed = list.split(', ').map((code) => ({ ...template, code }));
    codes = (await createMockLanguagesRepository(seed).findAll()).map((row) => row.code);
  });

  then(/^the codes should be in the order "([^"]*)"$/, (order: string) => {
    expect(codes.join(', ')).toBe(order);
  });
};

autoBindSteps([loadFeature(featurePath(__dirname, 'languages.order.service.feature'))], [steps]);
