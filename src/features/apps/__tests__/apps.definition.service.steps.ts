import { autoBindSteps, loadFeature, type StepDefinitions } from 'jest-cucumber';
import { featurePath } from '@test/support/test-app';
import { checkStructure, definitionSchema, type Definition, type Problem } from '../apps.definition';
import { definitionDocument as document, expandPlaceholders as expand, listOf as list, parseDefinition } from './definition.helpers';

const steps: StepDefinitions = ({ given, when, then }) => {
  let input: Record<string, unknown>;
  let parsed: ReturnType<typeof definitionSchema.safeParse> | undefined;
  let problems: Problem[] = [];

  const definition = (): Definition => parseDefinition(input);

  given('the definition:', (json: string) => {
    input = JSON.parse(expand(json)) as Record<string, unknown>;
  });

  given('a definition whose root has the fields:', (json: string) => {
    input = document(JSON.parse(expand(json)) as unknown[]);
  });

  given('the named definitions:', (json: string) => {
    input['definitions'] = JSON.parse(expand(json)) as unknown;
  });

  given(/^a definition at the schema version "(.*)"$/, (version: string) => {
    input = document([], {}, version);
  });

  given(/^a definition whose root has (\d+) string fields$/, (n: string) => {
    input = document(Array.from({ length: Number(n) }, (_, i) => ({ key: `f${String(i)}`, node: { type: 'string' } })));
  });

  given(/^a definition with (\d+) named string definitions, each used by a field$/, (n: string) => {
    const names = Array.from({ length: Number(n) }, (_, i) => `d${String(i)}`);
    input = document(
      names.map((name) => ({ key: name, node: { type: 'ref', definition: name } })),
      Object.fromEntries(names.map((name) => [name, { type: 'string' }])),
    );
  });

  when('I parse the definition', () => {
    parsed = definitionSchema.safeParse(input);
  });

  then('it should parse', () => {
    expect(parsed?.success ? 'parsed' : JSON.stringify(parsed?.error.issues)).toBe('parsed');
  });

  then(/^the parsed field "(.*)" should not be required$/, (key: string) => {
    const root = definition().root;
    expect(root.fields.find((f) => f.key === key)?.required).toBe(false);
  });

  then(/^the parsed root should have (\d+) fields and no named definitions$/, (n: string) => {
    const result = definition();
    expect([result.root.fields.length, Object.keys(result.definitions).length]).toEqual([Number(n), 0]);
  });

  then(/^it should be refused at "(.*)"$/, (path: string) => {
    if (!parsed || parsed.success) throw new Error('Expected the shape to be refused');
    const paths = parsed.error.issues.map((issue) => (issue.path.length === 0 ? '(root)' : issue.path.map(String).join('.')));
    expect(paths).toContain(path);
  });

  when('I check its structure', () => {
    problems = checkStructure(definition());
  });

  then('there should be no problems', () => {
    expect(problems).toEqual([]);
  });

  then(/^the problem codes should be "(.*)"$/, (codes: string) => {
    expect(problems.map((p) => p.code)).toEqual(list(codes));
  });

  then(/^the first problem's message should be "(.*)"$/, (message: string) => {
    expect(problems[0]?.message).toBe(message.replaceAll('\\"', '"'));
  });

  then(/^the problems should be at "(.*)"$/, (ats: string) => {
    expect(problems.map((p) => p.at)).toEqual(list(ats));
  });

  then('the problems should be:', (rows: { code: string; severity: string; path: string; at: string }[]) => {
    expect(problems.map((p) => ({ code: p.code, severity: p.severity, path: p.path ?? '', at: p.at ?? '' }))).toEqual(rows);
    for (const p of problems) expect(p.message.length).toBeGreaterThan(0);
  });
};

autoBindSteps([loadFeature(featurePath(__dirname, 'apps.definition.service.feature'))], [steps]);
