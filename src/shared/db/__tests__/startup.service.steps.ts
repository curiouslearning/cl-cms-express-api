import { autoBindSteps, loadFeature, type StepDefinitions } from 'jest-cucumber';
import { featurePath } from '@test/support/test-app';
import { describeDatabaseError } from '../startup';

const URL = 'postgres://cms:s3cret@db.example.org:6543/cms';

const coded = (code: string, message: string): Error => Object.assign(new Error(message), { code });

const steps: StepDefinitions = ({ when, then, and }) => {
  let explanation = '';

  when(/^the start-up fails with the error code "(.*)" and the message "(.*)"$/, (code: string, message: string) => {
    explanation = describeDatabaseError(coded(code, message), URL);
  });

  when(/^the start-up fails with a query error wrapping the code "(.*)"$/, (code: string) => {
    const wrapped = new Error('Failed query: select ... from "manifests"', { cause: coded(code, 'relation missing') });
    explanation = describeDatabaseError(wrapped, URL);
  });

  when(/^the start-up fails with the value "(.*)"$/, (value: string) => {
    explanation = describeDatabaseError(value, URL);
  });

  then(/^the explanation should contain "(.*)"$/, (text: string) => {
    expect(explanation).toContain(text);
  });

  and(/^the explanation should not contain "(.*)"$/, (text: string) => {
    expect(explanation).not.toContain(text);
  });
};

autoBindSteps([loadFeature(featurePath(__dirname, 'startup.service.feature'))], [steps]);
