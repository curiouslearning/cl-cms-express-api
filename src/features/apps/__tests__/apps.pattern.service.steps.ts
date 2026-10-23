import { autoBindSteps, loadFeature, type StepDefinitions } from 'jest-cucumber';
import { featurePath } from '@test/support/test-app';
import { checkPattern, type PatternCheck } from '../apps.pattern';

/** `{{N a}}` stands for N "a" characters. */
const patternOf = (text: string): string => text.replace(/\{\{(\d+) a\}\}/g, (_m, n: string) => 'a'.repeat(Number(n)));

const steps: StepDefinitions = ({ when, then }) => {
  let result: PatternCheck | undefined;

  when(/^I check the pattern "(.*)"$/, (text: string) => {
    result = checkPattern(patternOf(text));
  });

  then('the pattern should be accepted', () => {
    expect(result).toEqual({ ok: true });
  });

  then(/^the pattern should be refused as "(.*)" mentioning "(.*)"$/, (code: string, text: string) => {
    if (!result || result.ok) throw new Error(`Expected a refusal, got ${JSON.stringify(result)}`);
    expect(result.code).toBe(code);
    expect(result.reason).toContain(text);
  });
};

autoBindSteps([loadFeature(featurePath(__dirname, 'apps.pattern.service.feature'))], [steps]);
