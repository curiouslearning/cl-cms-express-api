import { autoBindSteps, loadFeature, type StepDefinitions } from 'jest-cucumber';
import { featurePath } from '@test/support/test-app';
import { exitCodeOf } from '../exit-codes';
import { parseRegisterLibraryArgs, type RegisterLibraryFlags } from '../register-library';

const steps: StepDefinitions = ({ when, then }) => {
  let flags: RegisterLibraryFlags | undefined;
  let error: unknown;

  when(/^I parse the register-library arguments "(.*?)"$/, (line: string) => {
    flags = undefined;
    error = undefined;
    try {
      flags = parseRegisterLibraryArgs(line.split(' ').filter((word) => word !== ''));
    } catch (thrown: unknown) {
      error = thrown;
    }
  });

  then(/^the flags should be "(.*)"$/, (text: string) => {
    expect(`dry run ${flags?.dryRun ? 'yes' : 'no'}, language ${flags?.language ?? '-'}, deployment ${flags?.deployment ?? '-'}`).toBe(text);
  });

  then(/^parsing should fail with exit code (\d+) naming "(.*)"$/, (code: string, text: string) => {
    expect(exitCodeOf(error)).toBe(Number(code));
    expect((error as Error).message).toContain(text);
  });

  then(/^parsing should fail naming "(.*)"$/, (text: string) => {
    expect((error as Error).message).toContain(text);
  });
};

autoBindSteps([loadFeature(featurePath(__dirname, 'register-library.service.feature'))], [steps]);
