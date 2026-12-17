// Fixtures: verbatim (LF) copies of ftm-cms's `content-schema.json` and `schemas/content-schema-3.0.0.public.json`
// from branch cms-schema-3 at 7cdbe4317ec428e654891f4885576026db8d2675; both files were last changed by 383e9df9, the
// commit that ships 3.0.0 (unchanged since, through fbf20024). When ftm-cms changes 3.0.x, refresh both fixtures and
// run this feature again.
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { autoBindSteps, loadFeature, type StepDefinitions } from 'jest-cucumber';
import { featurePath } from '@test/support/test-app';
import { checkDefinition, compileDefinition, serializeSchema } from '../apps.compile';
import { allNodes, type Definition } from '../apps.definition';
import { importJsonSchema } from '../apps.import';

const fixtureText = (name: string): string => readFileSync(path.join(__dirname, 'fixtures', name), 'utf8');

/** The JSON Pointer of the first difference between two JSON values (key order included), or undefined. */
function firstDifference(a: unknown, b: unknown, at = ''): string | undefined {
  if (typeof a !== 'object' || a === null || typeof b !== 'object' || b === null) return JSON.stringify(a) === JSON.stringify(b) ? undefined : at || '/';
  if (Array.isArray(a) !== Array.isArray(b)) return at || '/';
  const ak = Object.keys(a);
  const bk = Object.keys(b);
  for (let i = 0; i < Math.max(ak.length, bk.length); i += 1) {
    const key = ak[i] ?? bk[i] ?? '';
    if (ak[i] !== bk[i]) return `${at}/${key.replaceAll('~', '~0').replaceAll('/', '~1')} (key order or a missing key)`;
    const found = firstDifference((a as Record<string, unknown>)[key], (b as Record<string, unknown>)[key], `${at}/${key.replaceAll('~', '~0').replaceAll('/', '~1')}`);
    if (found !== undefined) return found;
  }
  return undefined;
}

/** Byte equality, failing with the first differing JSON Pointer. */
const expectBytes = (actual: unknown, fixture: string): void => {
  const expected = fixtureText(fixture);
  const text = serializeSchema(actual);
  if (text !== expected) {
    const pointer = firstDifference(actual, JSON.parse(expected) as unknown) ?? '(whitespace or the final newline)';
    throw new Error(`${fixture} differs at ${pointer}`);
  }
};

const steps: StepDefinitions = ({ when, then }) => {
  let definition: Definition | undefined;

  const imported = (): Definition => {
    if (!definition) throw new Error('Nothing imported');
    return definition;
  };

  when("I import ftm-cms's 3.0.0 authoring schema", () => {
    const outcome = importJsonSchema(JSON.parse(fixtureText('ftm-content-schema-3.0.0.json')) as unknown);
    if (!outcome.ok) throw new Error(outcome.reason);
    expect(outcome.warnings).toEqual([]);
    definition = outcome.definition;
  });

  then('the import should succeed without errors, warnings other than depth, or raw nodes', () => {
    const check = checkDefinition(imported());
    expect(check.errors).toEqual([]);
    expect(check.warnings.filter((w) => w.code !== 'NESTING_DEEP' && w.code !== 'NESTED_OBJECT_LISTS')).toEqual([]);
    expect(allNodes(imported()).filter(({ node }) => node.type === 'raw')).toEqual([]);
  });

  then(/^the imported definition should be at the schema version "(.*)"$/, (version: string) => {
    expect(imported().schemaVersion).toBe(version);
  });

  then(/^the compiled public schema should equal the fixture "(.*)" byte for byte$/, (fixture: string) => {
    expectBytes(compileDefinition(imported()).publicSchema, fixture);
  });

  then(/^the public schema's cms-\* definitions should be "(.*)", each equal to its entry in the fixture "(.*)" byte for byte$/, (names: string, fixture: string) => {
    const defs = compileDefinition(imported()).publicSchema['$defs'] as Record<string, unknown>;
    const reserved = Object.entries(defs).filter(([name]) => name.startsWith('cms-'));
    expect(reserved.map(([name]) => name).join(', ')).toBe(names);
    const expected = JSON.parse(fixtureText(fixture)) as Record<string, unknown>;
    for (const [name, value] of reserved) expect(serializeSchema(value)).toBe(serializeSchema(expected[name]));
  });

  then(/^the compiled authoring schema should equal the fixture "(.*)" byte for byte$/, (fixture: string) => {
    expectBytes(compileDefinition(imported()).compiled, fixture);
  });
};

autoBindSteps([loadFeature(featurePath(__dirname, 'apps.ftm-public-schema.service.feature'))], [steps]);
