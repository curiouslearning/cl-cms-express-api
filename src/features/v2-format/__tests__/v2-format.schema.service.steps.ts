import { readFileSync } from 'node:fs';
import path from 'node:path';
import { defineFeature, loadFeature } from 'jest-cucumber';
import { featurePath } from '@test/support/test-app';
import { V2_SCHEMAS, createV2Validator, type V2Check, type V2FileKind } from '..';

const feature = loadFeature(featurePath(__dirname, 'v2-format.schema.service.feature'));

const EXAMPLES = path.join(__dirname, '..', 'examples');
const KINDS: Record<string, V2FileKind> = { index: 'index', 'language file': 'languageFile', 'pack manifest': 'packManifest' };

type Json = Record<string, unknown> | unknown[];

const kindOf = (name: string): V2FileKind => {
  const kind = KINDS[name];
  if (kind === undefined) throw new Error(`Unknown file kind "${name}"`);
  return kind;
};

/** Reads a fresh copy of an example file. */
const example = (file: string): Json => JSON.parse(readFileSync(path.join(EXAMPLES, file), 'utf8')) as Json;

/** The parent container of a JSON Pointer and its last key. */
const parentOf = (doc: Json, pointer: string): { parent: Json; key: string } => {
  const keys = pointer.split('/').slice(1);
  const key = keys.pop();
  if (key === undefined) throw new Error(`Bad pointer "${pointer}"`);
  const parent = keys.reduce<unknown>((node, k) => (node as Record<string, unknown>)[k], doc);
  return { parent: parent as Json, key };
};

const at = (doc: unknown, pointer: string): unknown =>
  pointer
    .split('/')
    .slice(1)
    .reduce<unknown>((node, k) => (node as Record<string, unknown>)[k], doc);

const validate = (kind: V2FileKind, doc: unknown): V2Check<unknown> => createV2Validator()[kind](doc);

const issuesOf = (check: V2Check<unknown>): { path: string; message: string }[] => {
  if (check.valid) throw new Error('Expected the document to be invalid');
  return check.issues;
};

const appById = (doc: Json, id: string): Record<string, unknown> => {
  const apps = (doc as { apps: Record<string, unknown>[] }).apps;
  const app = apps.find((a) => a['id'] === id);
  if (app === undefined) throw new Error(`No app "${id}"`);
  return app;
};

/**
 * Every schema node that lists required properties is an object definition; it must refuse unknown fields. An `if`
 * node is a condition on an object defined elsewhere, not a definition, so it is skipped.
 */
const objectNodes = (node: unknown, where: string): { where: string; node: Record<string, unknown> }[] => {
  if (typeof node !== 'object' || node === null) return [];
  const entries = Object.entries(node as Record<string, unknown>).filter(([key]) => key !== 'if');
  const own = Array.isArray((node as Record<string, unknown>)['required']) ? [{ where, node: node as Record<string, unknown> }] : [];
  return [...own, ...entries.flatMap(([key, child]) => objectNodes(child, `${where}/${key}`))];
};

defineFeature(feature, (test) => {
  let doc: Json;

  const givenExample = (given: (m: RegExp, fn: (file: string) => void) => void): void => {
    given(/^the example "(.*)"$/, (file: string) => {
      doc = example(file);
    });
  };

  const thenFailsNaming = (then: (m: RegExp, fn: (kind: string, at: string, name: string) => void) => void): void => {
    then(/^validating it as an? (.*) should fail at "(.*)" naming "(.*)"$/, (kind, where, name) => {
      const issues = issuesOf(validate(kindOf(kind), doc));
      expect(issues).toContainEqual({ path: where, message: expect.stringContaining(`'${name}'`) as unknown });
    });
  };

  test('The checked-in examples pass their schema', ({ given, then }) => {
    givenExample(given);
    then(/^it should be a valid (.*)$/, (kind: string) => {
      expect(validate(kindOf(kind), doc)).toEqual({ valid: true, value: doc });
    });
  });

  test('The examples cover a two-tier app, a three-tier book app and an RTL language', ({ given, then, and }) => {
    givenExample(given);
    then(/^the app "(.*)" should have the packs "(.*)" and no book$/, (id: string, kinds: string) => {
      const app = appById(doc, id);
      expect((app['packs'] as { kind: string }[]).map((p) => p.kind).join(',')).toBe(kinds);
      expect(app['book']).toBeNull();
    });
    and(/^the app "(.*)" should have the packs "(.*)" and the book "(.*)"$/, (id: string, kinds: string, book: string) => {
      const app = appById(doc, id);
      expect((app['packs'] as { kind: string }[]).map((p) => p.kind).join(',')).toBe(kinds);
      expect(app['book']).toBe(book);
    });
    givenExample(given);
    then(/^the language "(.*)" should be "(.*)"$/, (code: string, direction: string) => {
      const languages = (doc as { languages: { code: string; direction: string }[] }).languages;
      expect(languages.find((l) => l.code === code)?.direction).toBe(direction);
    });
  });

  test('A missing required field is named', ({ given, when, then }) => {
    givenExample(given);
    when(/^the field "(.*)" is removed$/, (pointer: string) => {
      const { parent, key } = parentOf(doc, pointer);
      // eslint-disable-next-line @typescript-eslint/no-dynamic-delete -- removing the field is the point of the scenario
      delete (parent as Record<string, unknown>)[key];
    });
    thenFailsNaming(then);
  });

  const whenSet = (when: (m: RegExp, fn: (pointer: string, value: string) => void) => void): void => {
    when(/^the field "(.*)" is set to (.*)$/, (pointer: string, value: string) => {
      const { parent, key } = parentOf(doc, pointer);
      (parent as Record<string, unknown>)[key] = JSON.parse(value) as unknown;
    });
  };

  test('An unknown field is refused by the writer schema', ({ given, when, then }) => {
    givenExample(given);
    whenSet(when);
    thenFailsNaming(then);
  });

  test('A value outside its rule is refused', ({ given, when, then }) => {
    givenExample(given);
    whenSet(when);
    then(/^validating it as an? (.*) should fail at "(.*)"$/, (kind: string, where: string) => {
      expect(issuesOf(validate(kindOf(kind), doc)).map((i) => i.path)).toContain(where);
    });
  });

  test("Packs follow the app's tiers", ({ given, when, then }) => {
    givenExample(given);
    when(/^the packs of app (\d+) are "(.*)"$/, (index: string, kinds: string) => {
      const app = at(doc, `/apps/${index}`) as Record<string, unknown>;
      app['packs'] = kinds.split(',').map((kind, i) => ({ kind, id: `pack-${String(i)}`, size: 1 }));
    });
    then(/^validating it as an? (.*) should fail at "(.*)"$/, (kind: string, where: string) => {
      expect(issuesOf(validate(kindOf(kind), doc)).map((i) => i.path)).toContain(where);
    });
  });

  test('The schemas state the reader, versioning, id and icon rules', ({ then, and }) => {
    const descriptionAt = (kind: string, pointer: string): string => {
      const node = at(V2_SCHEMAS[kindOf(kind)], pointer === '' ? '' : `/${pointer}`) as { description?: unknown };
      return typeof node.description === 'string' ? node.description : '';
    };
    then(/^the "(.*)" schema description should say "(.*)"$/, (kind: string, text: string) => {
      expect(descriptionAt(kind, '')).toContain(text);
    });
    for (let i = 0; i < 5; i += 1) {
      and(/^the "(.*)" schema description should say "(.*)"$/, (kind: string, text: string) => {
        expect(descriptionAt(kind, '')).toContain(text);
      });
    }
    for (let i = 0; i < 4; i += 1) {
      and(/^the "(.*)" schema at "(.*)" should say "(.*)"$/, (kind: string, pointer: string, text: string) => {
        expect(descriptionAt(kind, pointer)).toContain(text);
      });
    }
    and('every object in every schema should refuse unknown fields', () => {
      const nodes = Object.entries(V2_SCHEMAS).flatMap(([kind, schema]) => objectNodes(schema, kind));
      expect(nodes.length).toBeGreaterThanOrEqual(8);
      expect(nodes.filter(({ node }) => node['additionalProperties'] !== false).map(({ where }) => where)).toEqual([]);
    });
  });

  test('A safe value stays valid', ({ given, when, then }) => {
    givenExample(given);
    whenSet(when);
    then(/^it should still be a valid (.*)$/, (kind: string) => {
      expect(validate(kindOf(kind), doc)).toEqual({ valid: true, value: doc });
    });
  });

  test('A missing book is the only problem reported', ({ given, when, then }) => {
    givenExample(given);
    when(/^the field "(.*)" is removed$/, (pointer: string) => {
      const { parent, key } = parentOf(doc, pointer);
      // eslint-disable-next-line @typescript-eslint/no-dynamic-delete -- removing the field is the point of the scenario
      delete (parent as Record<string, unknown>)[key];
    });
    then(
      /^validating it as an? (.*) should fail only at "(.*)" naming "(.*)"$/,
      (kind: string, where: string, name: string) => {
        expect(issuesOf(validate(kindOf(kind), doc))).toEqual([
          { path: where, message: expect.stringContaining(`'${name}'`) as unknown },
        ]);
      },
    );
  });
});
