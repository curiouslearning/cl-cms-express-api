import { autoBindSteps, loadFeature, type StepDefinitions } from 'jest-cucumber';
import { featurePath } from '@test/support/test-app';
import { compareText, textCollator } from '../collation';

const steps: StepDefinitions = ({ when, then }) => {
  let sorted: string[] = [];
  const list = (texts: string): string[] => texts.split(', ');

  when(/^I sort the texts "([^"]*)"$/, (texts: string) => {
    sorted = list(texts).sort(compareText);
  });
  then(/^the order should be "([^"]*)"$/, (expected: string) => {
    expect(sorted.join(', ')).toBe(expected);
  });
  then(/^"([^"]*)" and "([^"]*)" should not compare equal$/, (a: string, b: string) => {
    expect(textCollator.compare(a, b)).not.toBe(0);
  });
};

autoBindSteps([loadFeature(featurePath(__dirname, 'collation.service.feature'))], [steps]);
