import { autoBindSteps, loadFeature, type StepDefinitions } from 'jest-cucumber';
import { featurePath } from '@test/support/test-app';
import { assertLocalDatabaseUrl, describeDatabaseUrl, isLocalDatabaseUrl } from '../local';

const steps: StepDefinitions = ({ when, then, and }) => {
  let message = '';

  then(/^the database URL "(.*)" should be local$/, (url: string) => {
    expect(isLocalDatabaseUrl(url)).toBe(true);
  });

  then(/^the database URL "(.*)" should not be local$/, (url: string) => {
    expect(isLocalDatabaseUrl(url)).toBe(false);
  });

  when(/^"(.*)" checks the database URL "(.*)"$/, (purpose: string, url: string) => {
    try {
      assertLocalDatabaseUrl(url, purpose);
      message = '';
    } catch (error: unknown) {
      message = error instanceof Error ? error.message : String(error);
    }
  });

  then(/^it should fail with a message containing "(.*)"$/, (text: string) => {
    expect(message).toContain(text);
  });

  and(/^the message should contain "(.*)"$/, (text: string) => {
    expect(message).toContain(text);
  });

  and(/^the message should not contain "(.*)"$/, (text: string) => {
    expect(message).not.toContain(text);
  });

  then(/^the database URL "(.*)" should be described as "(.*)"$/, (url: string, description: string) => {
    expect(describeDatabaseUrl(url)).toBe(description);
  });
};

autoBindSteps([loadFeature(featurePath(__dirname, 'local.service.feature'))], [steps]);
