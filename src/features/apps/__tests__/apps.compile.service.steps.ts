import { readFileSync } from 'node:fs';
import path from 'node:path';
import { autoBindSteps, loadFeature, type StepDefinitions } from 'jest-cucumber';
import { featurePath } from '@test/support/test-app';
import { checkDefinition, CMS_PUBLIC_DEFS, compileDefinition, serializeSchema, type CompiledSchemas, type DefinitionCheck } from '../apps.compile';
import { compileSchema } from '../apps.json-schema';
import { definitionDocument, listOf, parseDefinition } from './definition.helpers';

type JsonObject = Record<string, unknown>;

const fixture = (name: string): string => readFileSync(path.join(__dirname, 'fixtures', name), 'utf8');

/** A value at a dotted path. */
const at = (value: unknown, dotted: string): unknown =>
  dotted.split('.').reduce<unknown>((v, key) => (typeof v === 'object' && v !== null ? (v as JsonObject)[key] : undefined), value);

const steps: StepDefinitions = ({ given, when, then }) => {
  let input: JsonObject;
  let schemas: CompiledSchemas | undefined;
  let check: DefinitionCheck | undefined;

  const compiled = (): CompiledSchemas => {
    if (!schemas) throw new Error('Nothing compiled yet');
    return schemas;
  };
  const checked = (): DefinitionCheck => {
    if (!check) throw new Error('Nothing checked yet');
    return check;
  };
  const schemaOf = (which: string): JsonObject => (which === 'authoring' ? compiled().compiled : compiled().publicSchema);

  given('the definition:', (json: string) => {
    input = JSON.parse(json) as JsonObject;
  });

  given(/^a definition whose root has the field "(.*)" with the node (.*)$/, (key: string, json: string) => {
    input = definitionDocument([{ key, node: JSON.parse(json) as unknown }]);
  });

  given('the named definitions:', (json: string) => {
    input['definitions'] = JSON.parse(json) as unknown;
  });

  given(/^a definition nesting objects (\d+) deep with a field defaulting badly at the bottom$/, (n: string) => {
    let node: JsonObject = { type: 'object', fields: [{ key: 'bad', node: { type: 'integer', maximum: 1, default: 2 } }] };
    for (let k = Number(n); k >= 2; k -= 1) node = { type: 'object', fields: [{ key: `o${String(k)}`, node }] };
    input = { format: 'cms-definition/1', schemaVersion: '1.0.0', root: node };
  });

  when('I compile the definition', () => {
    schemas = compileDefinition(parseDefinition(input));
  });

  when('I check the definition', () => {
    check = checkDefinition(parseDefinition(input));
  });

  then(/^the (authoring|public) property "(.*)" should be exactly (.*)$/, (which: string, key: string, json: string) => {
    const properties = schemaOf(which)['properties'] as JsonObject;
    expect(JSON.stringify(properties[key])).toBe(JSON.stringify(JSON.parse(json)));
  });

  then(/^the authoring property "(.*)" should have "x-cms-ref" and "properties.type.enum" equal to (.*)$/, (key: string, json: string) => {
    const node = (compiled().compiled['properties'] as JsonObject)[key];
    expect([at(node, 'x-cms-ref'), at(node, 'properties.type.enum')]).toEqual([JSON.parse(json), JSON.parse(json)]);
  });

  then(/^the (authoring|public) \$defs should be "(.*)"$/, (which: string, names: string) => {
    expect(Object.keys((schemaOf(which)['$defs'] as JsonObject | undefined) ?? {})).toEqual(listOf(names));
  });

  then(/^the (authoring|public) schema should have the keys "(.*)"$/, (which: string, keys: string) => {
    expect(Object.keys(schemaOf(which))).toEqual(listOf(keys));
  });

  then(/^the authoring schema's "(.*)" should be "(.*)"$/, (key: string, value: string) => {
    expect(compiled().compiled[key]).toBe(value);
  });

  then('the public schema should hold no "x-cms-" keyword', () => {
    expect(JSON.stringify(compiled().publicSchema)).not.toMatch(/"x-cms-/);
  });

  then(/^the reserved public definitions, serialized, should equal the fixture "(.*)" byte for byte$/, (name: string) => {
    expect(serializeSchema(CMS_PUBLIC_DEFS)).toBe(fixture(name));
  });

  then(/^each reserved definition in the public schema should equal its entry in the fixture "(.*)" byte for byte$/, (name: string) => {
    const defs = compiled().publicSchema['$defs'] as JsonObject;
    const expected = JSON.parse(fixture(name)) as JsonObject;
    const reserved = Object.entries(defs).filter(([key]) => key.startsWith('cms-'));
    expect(reserved.length).toBeGreaterThan(0);
    for (const [key, value] of reserved) expect(serializeSchema(value)).toBe(serializeSchema(expected[key]));
  });

  then(/^the (authoring|public) schema should (accept|refuse) (.*)$/, (which: string, verdict: string, json: string) => {
    const validate = compileSchema(schemaOf(which));
    expect(validate(JSON.parse(json)) ? 'accept' : 'refuse').toBe(verdict);
  });

  then('the check should not be ok', () => {
    expect(checked().ok).toBe(false);
  });

  then('the check should be ok with no errors', () => {
    expect([checked().ok, checked().errors]).toEqual([true, []]);
  });

  then(/^the check errors should be "(.*)" at "(.*)"$/, (code: string, pointer: string) => {
    expect(checked().errors.map((p) => [p.code, p.at])).toEqual([[code, pointer]]);
  });

  then(/^the check error codes should be "(.*)"$/, (codes: string) => {
    expect(checked().errors.map((p) => p.code)).toEqual(listOf(codes));
  });

  then(/^the check errors should be at "(.*)"$/, (pointers: string) => {
    expect(checked().errors.map((p) => p.at)).toEqual(listOf(pointers));
  });

  then(/^the check warnings should be "(.*)"$/, (codes: string) => {
    expect(checked().warnings.map((p) => p.code)).toEqual(listOf(codes));
  });

  then('the check should have no schemas', () => {
    expect([checked().compiled, checked().publicSchema]).toEqual([null, null]);
  });

  then('the check should have both schemas', () => {
    expect([typeof checked().compiled, typeof checked().publicSchema]).toEqual(['object', 'object']);
    expect(checked().compiled).not.toBeNull();
  });
};

autoBindSteps([loadFeature(featurePath(__dirname, 'apps.compile.service.feature'))], [steps]);
