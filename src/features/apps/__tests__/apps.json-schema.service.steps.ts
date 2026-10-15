import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { autoBindSteps, loadFeature, type StepDefinitions } from 'jest-cucumber';
import { featurePath } from '@test/support/test-app';
import { ftmEnglishStarterFixture, ftmSchemaFixture } from '../apps.fixtures';
import {
  checkSchema,
  CMS_SOURCE_KEYWORD,
  compileSchema,
  createValidatorCache,
  MAX_CONTENT_ISSUES,
  validateWith,
  type ContentCheck,
  type SchemaCheck,
  type ValidatorCache,
} from '../apps.json-schema';

const parse = (json: string): unknown => JSON.parse(json);
const asSchema = (json: string): Record<string, unknown> => parse(json) as Record<string, unknown>;

/** Validates once, without a cache. */
const validateOnce = (schema: unknown, data: unknown): ContentCheck => {
  const checked = checkSchema(schema);
  if (!checked.ok) throw new Error(`Schema refused: ${checked.message}`);
  return validateWith(checked.validate, data);
};

const steps: StepDefinitions = ({ given, when, then }) => {
  let checked: SchemaCheck | undefined;
  let result: ContentCheck | undefined;
  let cache: ValidatorCache;
  let compiles = 0;
  let failure: unknown;
  let annotated: unknown;

  const counting = (schema: Record<string, unknown>) => {
    compiles += 1;
    return compileSchema(schema);
  };

  const invalid = (): Extract<ContentCheck, { valid: false }> => {
    if (!result || result.valid) throw new Error(`Expected an invalid document, got ${JSON.stringify(result)}`);
    return result;
  };

  then(/^the FTM schema fixture file should have the sha256 "(.*)"$/, (sha: string) => {
    const bytes = readFileSync(path.join(__dirname, '..', 'fixtures', 'ftm-content-schema.json'));
    expect(createHash('sha256').update(bytes).digest('hex')).toBe(sha);
  });

  then(/^the FTM schema fixture should have no "(.*)"$/, (key: string) => {
    expect(Object.keys(ftmSchemaFixture())).not.toContain(key);
  });

  then('the FTM schema fixture should annotate exactly:', (table: { property: string; source: string }[]) => {
    /** Every property carrying x-cms-source, anywhere in the schema, by property name. */
    const found: Record<string, unknown> = {};
    const walk = (node: unknown): void => {
      if (Array.isArray(node)) {
        node.forEach(walk);
        return;
      }
      if (typeof node !== 'object' || node === null) return;
      for (const [key, value] of Object.entries(node)) {
        if (typeof value === 'object' && value !== null && CMS_SOURCE_KEYWORD in value) {
          found[key] = (value as Record<string, unknown>)[CMS_SOURCE_KEYWORD];
        }
        walk(value);
      }
    };
    walk(ftmSchemaFixture());
    expect(found).toEqual(Object.fromEntries(table.map(({ property, source }) => [property, parse(source)])));
  });

  when('I check the FTM schema fixture', () => {
    checked = checkSchema(ftmSchemaFixture());
  });

  given(/^the annotated schema (.+)$/, (json: string) => {
    annotated = parse(json);
  });

  when('I check the annotated schema', () => {
    checked = checkSchema(annotated);
  });

  when(/^I validate the document (.+) against the annotated schema$/, (data: string) => {
    result = validateOnce(annotated, parse(data));
  });

  when(/^I check the schema (.+)$/, (json: string) => {
    checked = checkSchema(parse(json));
  });

  then(/^the schema should be accepted with the version "(.*)"$/, (version: string) => {
    expect(checked).toMatchObject({ ok: true, version });
  });

  then(/^the schema should be refused with a message mentioning "(.*)"$/, (text: string) => {
    if (!checked || checked.ok) throw new Error('Expected the schema to be refused');
    expect(checked.message).toContain(text);
  });

  when('I validate the English starter fixture against the FTM schema fixture', () => {
    result = validateOnce(ftmSchemaFixture(), ftmEnglishStarterFixture());
  });

  when(/^I validate the English starter fixture with "(.*)" removed against the FTM schema fixture$/, (path: string) => {
    const document = ftmEnglishStarterFixture();
    const keys = path.split('/');
    const last = keys.pop() ?? '';
    const parent = keys.reduce<unknown>((value, key) => (value as Record<string, unknown>)[key], document);
    Reflect.deleteProperty(parent as object, last);
    result = validateOnce(ftmSchemaFixture(), document);
  });

  when(/^I validate the document (.+) against the schema (.+)$/, (data: string, schema: string) => {
    result = validateOnce(parse(schema), parse(data));
  });

  when(/^I validate a document with (\d+) wrong items against the schema (.+)$/, (count: string, schema: string) => {
    result = validateOnce(parse(schema), Array.from({ length: Number(count) }, (_, i) => i));
  });

  then('the document should be valid', () => {
    expect(result).toEqual({ valid: true });
  });

  then(/^the document should be invalid with (\d+) problems?$/, (total: string) => {
    expect(invalid().total).toBe(Number(total));
  });

  then('the problems should be:', (table: { path: string; message: string }[]) => {
    expect(invalid().issues).toEqual(table);
  });

  then(/^(\d+) problems should be listed, the first at "(.*)" and the last at "(.*)"$/, (count: string, first: string, last: string) => {
    const { issues } = invalid();
    expect(issues).toHaveLength(Number(count));
    expect(Number(count)).toBe(MAX_CONTENT_ISSUES);
    expect(issues[0]?.path).toBe(first);
    expect(issues.at(-1)?.path).toBe(last);
  });

  given('a validator cache', () => {
    compiles = 0;
    cache = createValidatorCache({ compile: counting });
  });

  given(/^a validator cache of at most (\d+) validators$/, (max: string) => {
    compiles = 0;
    cache = createValidatorCache({ max: Number(max), compile: counting });
  });

  when(/^I validate (.+) for app "(.*)" with the (?:stored )?schema (.+)$/, (data: string, id: string, schema: string) => {
    failure = undefined;
    const parsed = asSchema(schema);
    try {
      result = cache.validate({ id, schemaVersion: String(parsed['x-schema-version']), schema: parsed }, parse(data));
    } catch (error: unknown) {
      failure = error;
    }
  });

  then(/^the cache should have compiled (\d+) schemas?$/, (count: string) => {
    expect(compiles).toBe(Number(count));
  });

  then('the last document should be valid', () => {
    expect(failure).toBeUndefined();
    expect(result).toEqual({ valid: true });
  });

  then('the last document should be invalid', () => {
    expect(invalid().total).toBeGreaterThan(0);
  });

  then(/^validating should fail with "(.*)"$/, (text: string) => {
    expect(failure).toBeInstanceOf(Error);
    expect((failure as Error).message).toContain(text);
  });
};

autoBindSteps([loadFeature(featurePath(__dirname, 'apps.json-schema.service.feature'))], [steps]);
