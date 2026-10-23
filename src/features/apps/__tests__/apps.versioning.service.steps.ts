import { autoBindSteps, loadFeature, type StepDefinitions } from 'jest-cucumber';
import { featurePath } from '@test/support/test-app';
import { checkDefinition, type DefinitionCheck } from '../apps.compile';
import type { Definition } from '../apps.definition';
import { compareVersions, suggestVersion, type Change, type VersionSuggestion } from '../apps.versioning';
import { definitionDocument, listOf, parseDefinition } from './definition.helpers';

const steps: StepDefinitions = ({ given, when, then }) => {
  let latest: Definition | null = null;
  let next: Definition;
  let suggestion: VersionSuggestion | undefined;
  let check: DefinitionCheck | undefined;

  const suggested = (): VersionSuggestion => {
    if (!suggestion) throw new Error('No suggestion yet');
    return suggestion;
  };
  const build = (version: string, fields: string, definitions?: string): Definition =>
    parseDefinition(
      definitionDocument(JSON.parse(fields) as unknown[], definitions === undefined ? {} : (JSON.parse(definitions) as Record<string, unknown>), version),
    );
  const rowsOf = (changes: Change[]) => changes.map((c) => ({ code: c.code, path: c.path, at: c.at ?? '' }));

  then(/^"(.*)" should be greater than "(.*)"$/, (a: string, b: string) => {
    expect([compareVersions(a, b), compareVersions(b, a)]).toEqual([1, -1]);
  });

  then(/^"(.*)" should equal "(.*)" in precedence$/, (a: string, b: string) => {
    expect(compareVersions(a, b)).toBe(0);
  });

  given('no latest version', () => {
    latest = null;
  });

  given(/^the latest version "(.*)" has the fields (\[.*\]) and the definitions (\{.*\})$/, (version: string, fields: string, defs: string) => {
    latest = build(version, fields, defs);
  });

  given(/^the latest version "(.*)" has the fields (\[.*\])$/, (version: string, fields: string) => {
    latest = build(version, fields);
  });

  given(/^the next definition has the fields (\[.*\]) and the definitions (\{.*\})$/, (fields: string, defs: string) => {
    next = build('9.9.9', fields, defs);
  });

  given(/^the next definition has the fields (\[.*\])$/, (fields: string) => {
    next = build('9.9.9', fields);
  });

  given(/^the next definition at "(.*)" has the fields (\[.*\])$/, (version: string, fields: string) => {
    next = build(version, fields);
  });

  when('I suggest a version', () => {
    suggestion = suggestVersion(latest, next);
  });

  when(/^I suggest a version with a budget of (\d+) nodes$/, (limit: string) => {
    suggestion = suggestVersion(latest, next, Number(limit));
  });

  when('I check the next definition against the latest version', () => {
    check = checkDefinition(next, latest);
  });

  then(/^the suggestion should be "(.*)" "(.*)" from "(.*)"$/, (bump: string, version: string, from: string) => {
    expect([suggested().bump, suggested().suggested, suggested().latest]).toEqual([bump, version, from]);
  });

  then(/^the suggestion should be "(.*)" "(.*)" from no version$/, (bump: string, version: string) => {
    expect([suggested().bump, suggested().suggested, suggested().latest]).toEqual([bump, version, null]);
  });

  then(/^the suggestion should name its baseline "(.*)"$/, (key: string) => {
    expect(Object.keys(suggested())).toEqual([key, 'bump', 'suggested', 'breakingChanges', 'additiveChanges']);
  });

  then(/^the (breaking|additive) changes should be "(.*)"$/, (kind: string, codes: string) => {
    const changes = kind === 'breaking' ? suggested().breakingChanges : suggested().additiveChanges;
    expect(changes.map((c) => c.code)).toEqual(listOf(codes));
  });

  then(/^the (breaking|additive) changes should be:$/, (kind: string, rows: { code: string; path: string; at: string }[]) => {
    expect(rowsOf(kind === 'breaking' ? suggested().breakingChanges : suggested().additiveChanges)).toEqual(rows);
  });

  then('every change should have a message', () => {
    for (const c of [...suggested().breakingChanges, ...suggested().additiveChanges]) expect(c.message.length).toBeGreaterThan(0);
  });

  then(/^the check warnings should be "(.*)"$/, (codes: string) => {
    expect(check?.warnings.map((p) => p.code)).toEqual(listOf(codes));
  });

  then(/^the check's suggestion should be "(.*)" "(.*)"$/, (bump: string, version: string) => {
    expect([check?.versionSuggestion.bump, check?.versionSuggestion.suggested]).toEqual([bump, version]);
  });
};

autoBindSteps([loadFeature(featurePath(__dirname, 'apps.versioning.service.feature'))], [steps]);
