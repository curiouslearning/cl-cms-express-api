import { parse } from 'node:querystring';
import type { Request, Response } from 'express';
import { autoBindSteps, loadFeature, type StepDefinitions } from 'jest-cucumber';
import { featurePath } from '@test/support/test-app';
import { ValidationError, type ValidationIssue } from '../errors';
import { findNul, refuseNul } from '../nul';

/** `levels` arrays inside each other, the innermost holding one string with a NUL. Built without recursion. */
const nested = (levels: number): unknown => {
  let value: unknown = 'a\u0000b';
  for (let i = 0; i < levels; i += 1) value = [value];
  return value;
};

const steps: StepDefinitions = ({ when, then }) => {
  let found: ValidationIssue[] = [];

  when(/^I look for NUL in (?!a list|a value nested)(.*)$/, (json: string) => {
    found = findNul(JSON.parse(json) as unknown);
  });
  when(/^I look for NUL in a list of (\d+) strings that each hold one$/, (count: string) => {
    found = findNul(Array.from({ length: Number(count) }, (_, i) => `${String(i)}\u0000`));
  });
  when(/^I look for NUL in a value nested (\d+) levels deep that holds one at the bottom$/, (levels: string) => {
    found = findNul(nested(Number(levels)));
  });

  then(/^it should be found once, at the path (.*), with "(.*)"$/, (path: string, message: string) => {
    expect(found).toEqual([{ path: JSON.parse(path) as unknown, message }]);
  });
  then('nothing should be found', () => {
    expect(found).toEqual([]);
  });
  then(/^it should be found at (\d+) places, the first at the path (.*) and the last at the path (.*)$/, (count: string, first: string, last: string) => {
    expect(found).toHaveLength(Number(count));
    expect(found[0]?.path).toEqual(JSON.parse(first));
    expect(found.at(-1)?.path).toEqual(JSON.parse(last));
  });
  // The middleware alone, on a request as Express gives it: the raw URL, and the query its parser decodes.
  let refused: unknown;
  let passed = false;
  when(/^the request "(.*)" goes through the NUL check$/, (url: string) => {
    const req = { originalUrl: url, query: parse(url.split('?')[1] ?? ''), body: undefined } as unknown as Request;
    refused = undefined;
    passed = false;
    try {
      refuseNul()(req, {} as Response, () => {
        passed = true;
      });
    } catch (error: unknown) {
      refused = error;
    }
  });
  then(/^it should be (let through|refused for the URL path)$/, (outcome: string) => {
    if (outcome === 'let through') {
      expect(refused).toBeUndefined();
      expect(passed).toBe(true);
      return;
    }
    expect(refused).toBeInstanceOf(ValidationError);
    expect((refused as ValidationError).message).toBe('The URL path cannot contain the NUL character (U+0000)');
    expect(passed).toBe(false);
  });

  then(/^it should be found once, (\d+) levels deep$/, (levels: string) => {
    expect(found).toHaveLength(1);
    expect(found[0]?.path).toHaveLength(Number(levels));
  });
};

autoBindSteps([loadFeature(featurePath(__dirname, 'nul.service.feature'))], [steps]);
