// Validation of the v2 device files (spec 026, CLT-202) against the checked-in JSON Schemas (Ajv 2020, as in
// `apps.json-schema.ts`). This is the writer's check: the schemas are strict.
import type { ErrorObject, ValidateFunction } from 'ajv';
// The explicit `.js` lets Node's ES module loader find the file (ajv has no `exports` map).
import Ajv2020 from 'ajv/dist/2020.js';
import indexSchema from './schema/index.schema.json';
import languageSchema from './schema/language.schema.json';
import packManifestSchema from './schema/pack-manifest.schema.json';
import { appId } from './v2-format.paths';
import type { PackManifest, V2Index, V2LanguageFile } from './v2-format.types';

/** The JSON Schemas of the v2 files, keyed by file kind. */
export const V2_SCHEMAS = {
  index: indexSchema,
  languageFile: languageSchema,
  packManifest: packManifestSchema,
} as const;

export type V2FileKind = keyof typeof V2_SCHEMAS;

/** One problem: a JSON Pointer (`/` for the root) and a message that names the field. */
export interface V2Issue {
  path: string;
  message: string;
}

export type V2Check<T> = { valid: true; value: T } | { valid: false; issues: V2Issue[] };

export interface V2Validator {
  index: (data: unknown) => V2Check<V2Index>;
  languageFile: (data: unknown) => V2Check<V2LanguageFile>;
  packManifest: (data: unknown) => V2Check<PackManifest>;
}

const issueOf = ({ instancePath, keyword, params, message }: ErrorObject): V2Issue => {
  const extra: unknown =
    keyword === 'additionalProperties' ? (params as Record<string, unknown>)['additionalProperty'] : undefined;
  return {
    path: instancePath === '' ? '/' : instancePath,
    message: typeof extra === 'string' ? `must NOT have additional property '${extra}'` : (message ?? 'is invalid'),
  };
};

/** Plain code-unit order (locale-independent), the same order the publisher sorts with. */
const compare = (a: string, b: string): number => (a < b ? -1 : a > b ? 1 : 0);

/** Writer check (research R5): `languages[]` is sorted by `englishName`, then `code`. */
const languageOrder = (index: V2Index): V2Issue[] => {
  const outOfOrder = index.languages.findIndex((language, i) => {
    const previous = index.languages[i - 1];
    if (previous === undefined) return false;
    const byName = compare(previous.englishName, language.englishName);
    return byName > 0 || (byName === 0 && compare(previous.code, language.code) >= 0);
  });
  return outOfOrder === -1
    ? []
    : [{ path: `/languages/${String(outOfOrder)}`, message: 'languages must be sorted by englishName, then code (no duplicates)' }];
};

/**
 * Writer check: a value listed twice, wherever the copies are (not only next to each other). Each later copy is reported
 * at `<list>/<i>/<field>`, naming the value and where it first appeared.
 */
const duplicates = (list: string, field: string, values: string[]): V2Issue[] => {
  const first = new Map<string, number>();
  return values.flatMap((value, i) => {
    const seen = first.get(value);
    if (seen === undefined) {
      first.set(value, i);
      return [];
    }
    return [{ path: `${list}/${String(i)}/${field}`, message: `duplicate ${field} "${value}" (also at ${list}/${String(seen)})` }];
  });
};

/** Writer check: `publishedAt` is a real calendar day (the schema pattern allows 02-30 or 04-31). */
const realDay = (index: V2Index): V2Issue[] => {
  const [year = 0, month = 0, day = 0] = index.publishedAt.slice(0, 10).split('-').map(Number);
  const daysInMonth = new Date(Date.UTC(year, month, 0)).getUTCDate();
  if (day <= daysInMonth) return [];
  const yearMonth = index.publishedAt.slice(0, 7);
  return [{ path: '/publishedAt', message: `must be a real date (${yearMonth} has ${String(daysInMonth)} days)` }];
};

/** Writer checks of the index: a real publish date, languages in order, each code once. */
const indexChecks = (index: V2Index): V2Issue[] => [
  ...realDay(index),
  ...languageOrder(index),
  ...duplicates(
    '/languages',
    'code',
    index.languages.map((language) => language.code),
  ),
];

/**
 * Writer check (CLT-130): the asset set is sorted by key in plain code-unit order. A later copy of a key is the
 * duplicate check's to report, so it is skipped here.
 */
const assetOrder = (assets: readonly { key: string }[]): V2Issue[] => {
  const seen = new Set<string>();
  let previous: string | undefined;
  for (const [i, { key }] of assets.entries()) {
    if (seen.has(key)) continue;
    seen.add(key);
    if (previous !== undefined && compare(previous, key) > 0) {
      return [{ path: `/assets/${String(i)}`, message: 'assets must be sorted by key (plain code-unit order)' }];
    }
    previous = key;
  }
  return [];
};

/** Writer check (CLT-130): the asset set, when there is one, is in key order and lists each key once. */
const assetChecks = (file: V2LanguageFile): V2Issue[] =>
  file.assets === undefined
    ? []
    : [
        ...assetOrder(file.assets),
        ...duplicates(
          '/assets',
          'key',
          file.assets.map((asset) => asset.key),
        ),
      ];

/** Writer check (research R5): every app id is `<engine>[:<book>]::<langCode>` of its own fields, and is used once. */
const appIds = (file: V2LanguageFile): V2Issue[] => [
  ...file.apps.flatMap((app, i) => {
    const expected = appId(app.engine, app.book, file.langCode);
    return app.id === expected ? [] : [{ path: `/apps/${String(i)}/id`, message: `must be "${expected}"` }];
  }),
  ...duplicates(
    '/apps',
    'id',
    file.apps.map((app) => app.id),
  ),
];

const checkWith =
  <T>(validate: ValidateFunction, writerChecks: (value: T) => V2Issue[]): ((data: unknown) => V2Check<T>) =>
  (data) => {
    if (!validate(data)) return { valid: false, issues: (validate.errors ?? []).map(issueOf) };
    const value = data as T;
    const issues = writerChecks(value);
    return issues.length === 0 ? { valid: true, value } : { valid: false, issues };
  };

/**
 * Compiles the three schemas once. After the schema passes, the index and language files also get the checks JSON
 * Schema cannot express (a real publish date, language order, duplicate language codes, app ids and duplicate app
 * ids, the asset set's key order and duplicate keys); readers never need them.
 */
export function createV2Validator(): V2Validator {
  const ajv = new Ajv2020({ strict: true, allErrors: true });
  return {
    index: checkWith<V2Index>(ajv.compile(indexSchema), indexChecks),
    languageFile: checkWith<V2LanguageFile>(ajv.compile(languageSchema), (file) => [...appIds(file), ...assetChecks(file)]),
    packManifest: checkWith<PackManifest>(ajv.compile(packManifestSchema), () => []),
  };
}
