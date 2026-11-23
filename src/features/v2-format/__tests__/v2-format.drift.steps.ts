import { defineFeature, loadFeature } from 'jest-cucumber';
import { featurePath } from '@test/support/test-app';
import {
  APP_URL_PATTERN,
  DIRECTIONS,
  ITEM_ID_PATTERN,
  LANGUAGE_ASSET_TYPES,
  ORIENTATIONS,
  PACK_FILE_PATH_PATTERN,
  PACK_KINDS,
  SCHEMA_VERSION,
  SLUG_PATTERN,
  USER_TYPES,
  type PackFile,
  type PackManifest,
  type V2App,
  type V2Icon,
  type V2Index,
  type V2IndexLanguage,
  type V2LanguageAsset,
  type V2LanguageFile,
  type V2Pack,
} from '..';
import { V2_SCHEMAS, type V2FileKind } from '..';

const feature = loadFeature(featurePath(__dirname, 'v2-format.drift.feature'));

/** The JSON type a TypeScript property type is written as (every number in the format is an integer). */
type JsonKind<V> = [V] extends [boolean]
  ? 'boolean'
  : [V] extends [number]
    ? 'integer'
    : [V] extends [string]
      ? 'string'
      : [V] extends [string | null]
        ? 'string|null'
        : [V] extends [number | null]
          ? 'integer|null'
          : [V] extends [readonly unknown[]]
            ? 'array'
            : 'object';

/** Exactly the keys of T (a missing or extra key fails `npm run typecheck`), each with its computed JSON type. */
type ShapeOf<T> = { [K in keyof T]-?: JsonKind<Exclude<T[K], undefined>> };

interface TypeSpec {
  shape: Record<string, string>;
  /** Enum values per property, from the `as const` arrays the types are built on. */
  enums?: Record<string, readonly string[]>;
  /** Constant values per property. */
  consts?: Record<string, unknown>;
  /** For arrays of objects: the `$ref` of their items. */
  items?: Record<string, string>;
  /** The type's optional properties: the schema lists them without requiring them (CLT-130). */
  optional?: readonly string[];
}

/** The optional keys of T: `optional` lists only those, so the compiler refuses a required key there. */
type OptionalKey<T> = { [K in keyof T]-?: object extends Pick<T, K> ? K : never }[keyof T] & string;

const index = {
  schemaVersion: 'integer',
  revision: 'integer',
  publishedAt: 'string',
  languages: 'array',
} satisfies ShapeOf<V2Index>;
const indexLanguage = {
  code: 'string',
  name: 'string',
  nativeName: 'string',
  englishName: 'string',
  script: 'string',
  direction: 'string',
  appCount: 'integer',
} satisfies ShapeOf<V2IndexLanguage>;
const languageFile = {
  schemaVersion: 'integer',
  revision: 'integer',
  langCode: 'string',
  apps: 'array',
  assets: 'array',
} satisfies ShapeOf<V2LanguageFile>;
const languageFileOptional: readonly OptionalKey<V2LanguageFile>[] = ['assets'];
const asset = { key: 'string', type: 'string', size: 'integer|null' } satisfies ShapeOf<V2LanguageAsset>;
const app = {
  id: 'string',
  engine: 'string',
  book: 'string|null',
  title: 'string',
  url: 'string',
  orientation: 'string',
  userType: 'string',
  cacheable: 'boolean',
  icon: 'object',
  packs: 'array',
} satisfies ShapeOf<V2App>;
const icon = { path: 'string', size: 'integer', sha256: 'string' } satisfies ShapeOf<V2Icon>;
const pack = { kind: 'string', id: 'string', size: 'integer' } satisfies ShapeOf<V2Pack>;
const packManifest = {
  itemId: 'string',
  version: 'integer',
  patchVersion: 'string',
  indexRel: 'string',
  files: 'array',
  totalBytes: 'integer',
} satisfies ShapeOf<PackManifest>;
const packFile = { path: 'string', size: 'integer', md5: 'string', sha256: 'string' } satisfies ShapeOf<PackFile>;

const TYPES: Record<string, TypeSpec> = {
  V2Index: { shape: index, consts: { schemaVersion: SCHEMA_VERSION }, items: { languages: '#/$defs/language' } },
  V2IndexLanguage: { shape: indexLanguage, enums: { direction: DIRECTIONS } },
  V2LanguageFile: {
    shape: languageFile,
    consts: { schemaVersion: SCHEMA_VERSION },
    items: { apps: '#/$defs/app', assets: '#/$defs/asset' },
    optional: languageFileOptional,
  },
  V2LanguageAsset: { shape: asset, enums: { type: LANGUAGE_ASSET_TYPES } },
  V2App: {
    shape: app,
    enums: { orientation: ORIENTATIONS, userType: USER_TYPES },
    items: { packs: '#/$defs/pack' },
  },
  V2Icon: { shape: icon },
  V2Pack: { shape: pack, enums: { kind: PACK_KINDS } },
  PackManifest: { shape: packManifest, items: { files: '#/$defs/file' } },
  PackFile: { shape: packFile },
};

const KINDS: Record<string, V2FileKind> = { index: 'index', 'language file': 'languageFile', 'pack manifest': 'packManifest' };

type Node = Record<string, unknown>;

const resolve = (root: Node, pointer: string): Node =>
  pointer
    .replace(/^#/, '')
    .split('/')
    .slice(1)
    .reduce<Node>((node, key) => node[key] as Node, root);

/** A property's JSON type: its `type`, the target of its `$ref`, or the `|`-joined types of its `anyOf`. */
const typeOf = (root: Node, node: Node): string => {
  if (typeof node['type'] === 'string') return node['type'];
  if (typeof node['$ref'] === 'string') return typeOf(root, resolve(root, node['$ref']));
  if (Array.isArray(node['anyOf'])) return (node['anyOf'] as Node[]).map((member) => typeOf(root, member)).join('|');
  return '?';
};

/** Every difference between a TypeScript-side spec and a schema object, in readable form. */
const differences = (spec: TypeSpec, root: Node, object: Node): string[] => {
  const properties = (object['properties'] ?? {}) as Record<string, Node>;
  const required = new Set((object['required'] ?? []) as string[]);
  const keys = [...new Set([...Object.keys(spec.shape), ...Object.keys(properties)])];
  return keys.flatMap((key) => {
    const property = properties[key];
    const kind = spec.shape[key];
    if (property === undefined) return [`${key}: in the type, not in the schema`];
    if (kind === undefined) return [`${key}: in the schema, not in the type`];
    const found: string[] = [];
    const optional = spec.optional?.includes(key) === true;
    if (!optional && !required.has(key)) found.push(`${key}: not required in the schema`);
    if (optional && required.has(key)) found.push(`${key}: required in the schema, optional in the type`);
    const schemaType = typeOf(root, property);
    if (schemaType !== kind) found.push(`${key}: type ${kind} in the type, ${schemaType} in the schema`);
    const typeEnum = spec.enums?.[key]?.join(',') ?? '';
    const schemaEnum = Array.isArray(property['enum']) ? (property['enum'] as string[]).join(',') : '';
    if (typeEnum !== schemaEnum) found.push(`${key}: enum ${typeEnum} in the type, ${schemaEnum} in the schema`);
    if (spec.consts?.[key] !== property['const']) found.push(`${key}: const differs`);
    const items = property['items'] as Node | undefined;
    if (spec.items?.[key] !== items?.['$ref']) found.push(`${key}: items differ`);
    return found;
  });
};

defineFeature(feature, (test) => {
  test('A type matches its schema object', ({ then }) => {
    then(/^the type "(.*)" should match the "(.*)" schema at "(.*)"$/, (type: string, file: string, at: string) => {
      const spec = TYPES[type];
      const kind = KINDS[file];
      if (spec === undefined || kind === undefined) throw new Error(`Unknown type "${type}" or file "${file}"`);
      const root = V2_SCHEMAS[kind] as Node;
      const object = resolve(root, at);
      expect(object['type']).toBe('object');
      expect(differences(spec, root, object)).toEqual([]);
    });
  });

  test('An optional field must be optional in the schema, and a required one required', ({ then, and }) => {
    const root = V2_SCHEMAS.languageFile as Node;
    const spec = TYPES['V2LanguageFile'];
    if (spec === undefined) throw new Error('No V2LanguageFile spec');
    then(/^comparing the language file shape with "(.*)" required to the schema should report "(.*)"$/, (key: string, expected: string) => {
      expect(differences({ ...spec, optional: (spec.optional ?? []).filter((name) => name !== key) }, root, root)).toEqual([expected]);
    });
    and(/^comparing the language file shape with "(.*)" optional to the schema should report "(.*)"$/, (key: string, expected: string) => {
      expect(differences({ ...spec, optional: [...(spec.optional ?? []), key] }, root, root)).toEqual([expected]);
    });
  });

  test('A difference is reported', ({ then }) => {
    then(
      /^comparing a shape with an extra "(.*)", a "(.*)" typed "(.*)" and an? "(.*)" enum without "(.*)" to the app schema should report:$/,
      (extra: string, field: string, kind: string, enumField: string, missing: string, table: { difference: string }[]) => {
        const spec: TypeSpec = {
          shape: { ...app, [extra]: 'string', [field]: kind },
          enums: { orientation: ORIENTATIONS, userType: USER_TYPES, [enumField]: ORIENTATIONS.filter((o) => o !== missing) },
          items: { packs: '#/$defs/pack' },
        };
        const root = V2_SCHEMAS.languageFile as Node;
        expect(differences(spec, root, resolve(root, '/$defs/app')).sort()).toEqual(
          table.map((row) => row.difference.replaceAll('\\|', '|')).sort(),
        );
      },
    );
  });

  test("The schemas use the path helpers' patterns", ({ then }) => {
    const PATTERNS: Record<string, string> = { APP_URL_PATTERN, ITEM_ID_PATTERN, PACK_FILE_PATH_PATTERN, SLUG_PATTERN };
    then(/^the "(.*)" schema at "(.*)" should have the pattern (.*)$/, (file: string, at: string, name: string) => {
      const kind = KINDS[file];
      const pattern = PATTERNS[name];
      if (kind === undefined || pattern === undefined) throw new Error(`Unknown file "${file}" or pattern "${name}"`);
      expect(resolve(V2_SCHEMAS[kind] as Node, at)['pattern']).toBe(pattern);
    });
  });
});
