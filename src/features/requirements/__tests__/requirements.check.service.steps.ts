import { autoBindSteps, loadFeature, type StepDefinitions } from 'jest-cucumber';
import { featurePath } from '@test/support/test-app';
import type { GameAssetType } from '@/shared/data/asset-registry';
import { checkRule, overallStatus } from '../requirements.check';
import type { CheckItem, Rule, RuleResult, Severity, Status } from '../requirements.types';

const item = (type: string, index: number, text: string, withAudio: boolean): CheckItem => ({
  id: `${type}-${String(index)}`,
  key: `en.${type}.${text}`,
  text,
  audioState: withAudio ? 'linked' : 'missing',
  // A word is split into one stone per letter unless a step says otherwise.
  segments: type === 'word' ? Array.from(text).length : null,
});

const steps: StepDefinitions = ({ given, when, then }) => {
  let rule: Rule;
  let items: CheckItem[] = [];
  let result: RuleResult;

  given(/^a rule needing (\d+) (\w+) items$/, (count: string, type: string) => {
    rule = { key: 'r', label: 'R', assetType: type as GameAssetType, filter: {}, minCount: Number(count), validations: [] };
    items = [];
  });

  given(/^the rule requires audio as (blocking|warning)$/, (severity: Severity) => {
    rule.validations.push({ type: 'audioRequired', severity });
  });

  given(/^the rule allows at most (\d+) characters as (blocking|warning)$/, (max: string, severity: Severity) => {
    rule.validations.push({ type: 'maxTextLength', severity, max: Number(max) });
  });

  given(/^the rule allows at most (\d+) stones as (blocking|warning)$/, (max: string, severity: Severity) => {
    rule.validations.push({ type: 'maxStones', severity, max: Number(max) });
  });

  given('every matching item must pass', () => {
    rule.allMustPass = true;
  });

  given(/^(\d+) (\w+) items? (with|without) audio$/, (count: string, type: string, audio: string) => {
    for (let index = 0; index < Number(count); index += 1) {
      items.push(item(type, items.length, `t${String(items.length)}`, audio === 'with'));
    }
  });

  given(/^an? (\w+) item "(.*)" with audio$/, (type: string, text: string) => {
    items.push(item(type, items.length, text, true));
  });

  given(/^a word item "(.*)" split into (\d+) stones$/, (text: string, stones: string) => {
    items.push({ ...item('word', items.length, text, true), segments: Number(stones) });
  });

  when('the rule is checked', () => {
    result = checkRule(rule, items);
  });

  then(
    /^the rule should be "(\w+)" with (\d+) matching, (\d+) passing and (\d+) short$/,
    (status: string, matching: string, passing: string, short: string) => {
      expect(result).toMatchObject({ status, matching: Number(matching), passing: Number(passing), short: Number(short) });
    },
  );

  then(/^(\d+) items? should be listed as failing$/, (count: string) => {
    expect(result.failures).toHaveLength(Number(count));
  });

  then(/^the rule should need (\d+)$/, (needed: string) => {
    expect(result.needed).toBe(Number(needed));
  });

  then(/^the item "(.*)" should pass every check$/, (text: string) => {
    expect(result.failures.map((failure) => failure.text)).not.toContain(text);
  });

  then(/^the item "(.*)" should fail "(\w+)" measured at (\d+)$/, (text: string, type: string, measured: string) => {
    const failed = result.failures.find((failure) => failure.text === text)?.failed ?? [];
    expect(failed.some((check) => check.type === type && check.measured === Number(measured))).toBe(true);
  });

  then(/^the overall status of "(.*)" should be "(\w+)"$/, (statuses: string, overall: string) => {
    const results = statuses
      .split(',')
      .map((status) => status.trim())
      .filter((status) => status !== '')
      .map((status) => ({ status: status as Status }));
    expect(overallStatus(results)).toBe(overall);
  });
};

autoBindSteps([loadFeature(featurePath(__dirname, 'requirements.check.service.feature'))], [steps]);
