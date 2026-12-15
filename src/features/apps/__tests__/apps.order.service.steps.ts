import { autoBindSteps, loadFeature, type StepDefinitions } from 'jest-cucumber';
import { featurePath } from '@test/support/test-app';
import { reverseHostLocale } from '@test/support/host-locale';
import { appsFixtures, FTM_APP_ID } from '../apps.fixtures';
import { byAppName, byContentName } from '../apps.repository';
import { createMockAppsRepository } from '../apps.repository.mock';

const steps: StepDefinitions = ({ given, when, then }) => {
  let restore: () => void = () => undefined;
  let sorted: string[] = [];

  afterEach(() => {
    restore();
  });

  const list = (text: string): string[] => text.split(', ');

  given('the host compares text in reverse', () => {
    ({ restore } = reverseHostLocale());
  });

  when(/^I sort apps named "([^"]*)"$/, (names: string) => {
    const [app] = appsFixtures().apps;
    if (!app) throw new Error('No app fixture');
    sorted = list(names)
      .map((name, index) => ({ ...app, name, id: `40000000-0000-4000-8000-00000000000${String(index)}` }))
      .sort(byAppName)
      .map((row) => row.name);
  });

  when(/^I sort gameplay documents "([^"]*)"$/, async (pairs: string) => {
    const [summary] = await createMockAppsRepository().listContents(FTM_APP_ID);
    if (!summary) throw new Error('No content fixture');
    sorted = list(pairs)
      .map((pair, index) => {
        const [name = '', langCode = ''] = pair.split('/');
        return { ...summary, name, langCode, id: `50000000-0000-4000-8000-00000000000${String(index)}` };
      })
      .sort(byContentName)
      .map((row) => `${row.name}/${row.langCode}`);
  });

  then(/^the (?:app names|documents) should be in the order "([^"]*)"$/, (order: string) => {
    expect(sorted.join(', ')).toBe(order);
  });
};

autoBindSteps([loadFeature(featurePath(__dirname, 'apps.order.service.feature'))], [steps]);
