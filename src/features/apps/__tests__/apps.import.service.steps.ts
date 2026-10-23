import { readFileSync } from 'node:fs';
import path from 'node:path';
import { autoBindSteps, loadFeature, type StepDefinitions } from 'jest-cucumber';
import { featurePath } from '@test/support/test-app';
import { ftmEnglishStarterFixture, ftmSchemaFixture } from '../apps.fixtures';
import { checkDefinition, compileDefinition, JSON_SCHEMA_2020, serializeSchema } from '../apps.compile';
import { allNodes, type Definition, type DefinitionNode } from '../apps.definition';
import { importJsonSchema, type ImportOutcome } from '../apps.import';
import { compileSchema } from '../apps.json-schema';
import { listOf } from './definition.helpers';

type JsonObject = Record<string, unknown>;

const testFixture = (name: string): unknown => JSON.parse(readFileSync(path.join(__dirname, 'fixtures', name), 'utf8')) as unknown;
const featureFixture = (name: string): string => readFileSync(path.join(__dirname, '..', 'fixtures', name), 'utf8');

/** Applies one mutation (`set` or `remove`) at a JSON Pointer of a copy of `document`. */
function mutate(document: JsonObject, op: string, pointer: string, value: string): JsonObject {
  const copy = structuredClone(document);
  const keys = pointer.slice(1).split('/');
  const last = keys.pop() ?? '';
  let target: unknown = copy;
  for (const key of keys) target = (target as Record<string, unknown>)[key];
  if (typeof target !== 'object' || target === null) throw new Error(`No parent at ${pointer}`);
  const container = target as Record<string, unknown>;
  if (op === 'remove') {
    if (!(last in container)) throw new Error(`Nothing to remove at ${pointer}`);
    Reflect.deleteProperty(container, last);
  } else container[last] = JSON.parse(value) as unknown;
  return copy;
}

const steps: StepDefinitions = ({ when, then }) => {
  let outcome: ImportOutcome | undefined;

  const imported = (): { definition: Definition; warnings: { code: string; path?: string; at?: string; message: string }[] } => {
    if (!outcome?.ok) throw new Error(`The import failed: ${outcome?.ok === false ? outcome.reason : 'nothing imported'}`);
    return outcome;
  };
  const field = (key: string): DefinitionNode | undefined => imported().definition.root.fields.find((f) => f.key === key)?.node;

  when(/^I import a schema whose property "(.*)" is (.*)$/, (key: string, json: string) => {
    outcome = importJsonSchema({
      $schema: JSON_SCHEMA_2020,
      'x-schema-version': '1.0.0',
      type: 'object',
      additionalProperties: false,
      properties: { [key]: JSON.parse(json) as unknown },
      $defs: { url: { type: 'string' } },
    });
  });

  when('I import the schema:', (json: string) => {
    outcome = importJsonSchema(JSON.parse(json) as unknown);
  });

  when('I import the FTM schema fixture', () => {
    outcome = importJsonSchema(ftmSchemaFixture());
  });

  then('the import should succeed', () => {
    imported();
  });

  then('the import should succeed with no warnings', () => {
    expect(imported().warnings).toEqual([]);
  });

  then(/^the import should be refused mentioning "(.*)"$/, (text: string) => {
    if (!outcome || outcome.ok) throw new Error(`Expected a refusal, got ${JSON.stringify(outcome)}`);
    expect(outcome.reason).toContain(text);
  });

  then(/^the imported field "(.*)" should be exactly (.*)$/, (key: string, json: string) => {
    expect(JSON.stringify(field(key))).toBe(JSON.stringify(JSON.parse(json)));
  });

  then(/^the imported field "(.*)" should be the raw fragment (.*)$/, (key: string, json: string) => {
    expect(JSON.stringify(field(key))).toBe(JSON.stringify({ type: 'raw', schema: JSON.parse(json) as unknown }));
  });

  then(/^the import warnings should be "(.*)" at "(.*)" mentioning "(.*)"$/, (code: string, at: string, text: string) => {
    const warnings = imported().warnings;
    expect(warnings.map((w) => [w.code, w.path])).toEqual([[code, at]]);
    expect(warnings[0]?.message).toContain(text);
  });

  then('the import warnings should be:', (rows: { code: string; path: string; mentioning: string }[]) => {
    const warnings = imported().warnings;
    expect(warnings.map((w) => ({ code: w.code, path: w.path ?? '' }))).toEqual(rows.map(({ code, path: p }) => ({ code, path: p })));
    rows.forEach((row, i) => {
      expect(warnings[i]?.message).toContain(row.mentioning);
    });
  });

  then('the imported definition should be exactly:', (json: string) => {
    expect(JSON.stringify(imported().definition)).toBe(JSON.stringify(JSON.parse(json)));
  });

  then(/^the imported schema version should be "(.*)"$/, (version: string) => {
    expect(imported().definition.schemaVersion).toBe(version);
  });

  then(/^checking the imported definition should report "(.*)"$/, (code: string) => {
    expect(checkDefinition(imported().definition).errors.map((p) => p.code)).toContain(code);
  });

  then(/^the imported definition should equal the fixture "(.*)"$/, (name: string) => {
    expect(serializeSchema(imported().definition)).toBe(featureFixture(name));
  });

  then('the imported definition should have no raw node', () => {
    expect(allNodes(imported().definition).filter(({ node }) => node.type === 'raw')).toEqual([]);
  });

  then('checking the imported definition should give no error and exactly the warnings:', (rows: { code: string; path: string; at: string; depth: string }[]) => {
    const check = checkDefinition(imported().definition);
    expect(check.errors).toEqual([]);
    expect(check.warnings.map((w) => ({ code: w.code, path: w.path ?? '', at: w.at ?? '', depth: String(w.depth ?? '') }))).toEqual(rows);
  });

  then('importing the compiled definition again should give the same definition', () => {
    const again = importJsonSchema(compileDefinition(imported().definition).compiled);
    if (!again.ok) throw new Error(again.reason);
    expect(serializeSchema(again.definition)).toBe(serializeSchema(imported().definition));
  });

  const verdicts = (document: unknown): [boolean, boolean] => {
    const original = compileSchema(ftmSchemaFixture());
    const compiled = compileSchema(compileDefinition(imported().definition).compiled);
    return [original(document), compiled(document)];
  };

  then('the original and the compiled schema should agree on the seeded starter, the full English and the full Arabic documents', () => {
    for (const document of [ftmEnglishStarterFixture(), testFixture('ftm-english-full.json'), testFixture('ftm-arabic-full.json')]) {
      const [original, compiled] = verdicts(document);
      expect(compiled).toBe(original);
    }
    expect(verdicts(ftmEnglishStarterFixture())).toEqual([true, true]);
  });

  then('the original and the compiled schema should agree on these mutations of the starter:', (rows: { op: string; pointer: string; value: string; original: string }[]) => {
    expect(rows.length).toBeGreaterThanOrEqual(40);
    for (const row of rows) {
      const document = mutate(ftmEnglishStarterFixture(), row.op, row.pointer, row.value);
      const [original, compiled] = verdicts(document);
      expect({ row: row.pointer, original: original ? 'valid' : 'invalid', compiled: compiled ? 'valid' : 'invalid' }).toEqual({
        row: row.pointer,
        original: row.original,
        compiled: row.original,
      });
    }
  });

  then(/^the import warning codes should be "(.*)"$/, (codes: string) => {
    expect(imported().warnings.map((w) => w.code)).toEqual(listOf(codes));
  });
};

autoBindSteps([loadFeature(featurePath(__dirname, 'apps.import.service.feature'))], [steps]);
