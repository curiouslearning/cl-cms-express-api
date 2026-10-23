import { autoBindSteps, loadFeature, type StepDefinitions } from 'jest-cucumber';
import { featurePath } from '@test/support/test-app';
import type { Problem } from '../apps.definition';
import { analyseDepth } from '../apps.guardrails';
import { definitionDocument, expandPlaceholders, listOf, parseDefinition } from './definition.helpers';

const steps: StepDefinitions = ({ given, when, then }) => {
  let input: Record<string, unknown>;
  let problems: Problem[] = [];

  given('a definition whose root has the fields:', (json: string) => {
    input = definitionDocument(JSON.parse(expandPlaceholders(json)) as unknown[]);
  });

  given('the named definitions:', (json: string) => {
    input['definitions'] = JSON.parse(json) as unknown;
  });

  given(/^a definition nesting objects (\d+) deep$/, (n: string) => {
    // The root is depth 1; field oK holds the object at depth K, the deepest one empty.
    let node: Record<string, unknown> = { type: 'object', fields: [] };
    for (let k = Number(n); k >= 2; k -= 1) node = { type: 'object', fields: [{ key: `o${String(k)}`, node }] };
    input = { format: 'cms-definition/1', schemaVersion: '1.0.0', root: node, definitions: {} };
  });

  given(/^a definition where each of (\d+) definitions uses the next one (\d+) times$/, (n: string, uses: string) => {
    const count = Number(n);
    const definitions: Record<string, unknown> = {};
    for (let i = 0; i < count; i += 1) {
      definitions[`d${String(i)}`] =
        i === count - 1
          ? { type: 'string' }
          : { type: 'map', values: { type: 'string' }, fields: Array.from({ length: Number(uses) }, (_, k) => ({ key: `k${String(k)}`, node: { type: 'ref', definition: `d${String(i + 1)}` } })) };
    }
    input = definitionDocument([{ key: 'start', node: { type: 'ref', definition: 'd0' } }], definitions);
  });

  when('I analyse its depth', () => {
    problems = analyseDepth(parseDefinition(input));
  });

  when(/^I analyse its depth with a budget of (\d+) nodes$/, (limit: string) => {
    problems = analyseDepth(parseDefinition(input), Number(limit));
  });

  then('the depth problems should be:', (rows: { code: string; severity: string; path: string; at: string; depth: string }[]) => {
    expect(
      problems.map((p) => ({ code: p.code, severity: p.severity, path: p.path ?? '', at: p.at ?? '', depth: p.depth === undefined ? '' : String(p.depth) })),
    ).toEqual(rows);
  });

  then(/^the depth problem codes should be "(.*)"$/, (codes: string) => {
    expect(problems.map((p) => p.code)).toEqual(listOf(codes));
  });

  then(/^the depth problem codes should end with "(.*)"$/, (code: string) => {
    expect(problems.at(-1)?.code).toBe(code);
    expect(problems.filter((p) => p.code === code)).toHaveLength(1);
  });

  then(/^the last depth problem should be "(.*)" at "(.*)" with depth (\d+)$/, (code: string, path: string, depth: string) => {
    expect(problems.at(-1)).toMatchObject({ code, path, depth: Number(depth) });
  });
};

autoBindSteps([loadFeature(featurePath(__dirname, 'apps.guardrails.service.feature'))], [steps]);
