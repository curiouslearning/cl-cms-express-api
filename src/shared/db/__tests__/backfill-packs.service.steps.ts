import { autoBindSteps, loadFeature, type StepDefinitions } from 'jest-cucumber';
import { featurePath } from '@test/support/test-app';
import { parseBackfillPacksArgs, type BackfillPacksFlags } from '../backfill-packs';
import { exitCodeOf } from '../exit-codes';

const steps: StepDefinitions = ({ when, then }) => {
  let flags: BackfillPacksFlags | undefined;
  let error: unknown;

  when(/^I parse the backfill-packs arguments "(.*?)"$/, (line: string) => {
    flags = undefined;
    error = undefined;
    try {
      flags = parseBackfillPacksArgs(line.split(' ').filter((word) => word !== ''));
    } catch (thrown: unknown) {
      error = thrown;
    }
  });

  then(/^the backfill-packs flags should be "(.*)"$/, (text: string) => {
    expect(`dry run ${flags?.dryRun ? 'yes' : 'no'}, deployment ${flags?.deployment ?? '-'}`).toBe(text);
  });

  then(/^parsing should fail with exit code (\d+) naming "(.*)"$/, (code: string, text: string) => {
    expect(exitCodeOf(error)).toBe(Number(code));
    expect((error as Error).message).toContain(text);
  });

  then(/^parsing should fail naming "(.*)"$/, (text: string) => {
    expect((error as Error).message).toContain(text);
  });
};

autoBindSteps([loadFeature(featurePath(__dirname, 'backfill-packs.service.feature'))], [steps]);
