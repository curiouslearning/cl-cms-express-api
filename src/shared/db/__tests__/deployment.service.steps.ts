import { autoBindSteps, loadFeature, type StepDefinitions } from 'jest-cucumber';
import { featurePath } from '@test/support/test-app';
import type { Database } from '../client';
import { deploymentNameProblem, markDeployment } from '../deployment';

/** `\n` in a table cell stands for a line break. */
const unescape = (value: string): string => value.replace(/\\n/g, '\n');

const steps: StepDefinitions = ({ when, then, and }) => {
  let touched = false;
  let failure: string | undefined;

  /** Any use of the database is recorded and fails: marking must refuse first. */
  const db = new Proxy({} as Database, {
    get: () => {
      touched = true;
      throw new Error('the database was used');
    },
  });

  when(/^the database is marked as "([\s\S]*)"$/, async (value: string) => {
    touched = false;
    failure = undefined;
    try {
      await markDeployment(db, unescape(value));
    } catch (error: unknown) {
      failure = error instanceof Error ? error.message : String(error);
    }
  });

  then(/^marking should fail naming "(.*)" and "(.*)"$/, (first: string, second: string) => {
    expect(failure).toContain(first);
    expect(failure).toContain(second);
  });

  and('the database should not have been touched', () => {
    expect(touched).toBe(false);
  });

  then(/^"(.*)" should be (accepted|refused) as a deployment name$/, (value: string, verdict: string) => {
    expect(deploymentNameProblem(value) === undefined ? 'accepted' : 'refused').toBe(verdict);
  });
};

autoBindSteps([loadFeature(featurePath(__dirname, 'deployment.service.feature'))], [steps]);
