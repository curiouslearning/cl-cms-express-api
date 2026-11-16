// Validation of the v2 device files (spec 026, CLT-202) against the checked-in JSON Schemas (Ajv 2020, as in
// `apps.json-schema.ts`). This is the writer's check: the schemas are strict.
import type { ErrorObject, ValidateFunction } from 'ajv';
// The explicit `.js` lets Node's ES module loader find the file (ajv has no `exports` map).
import Ajv2020 from 'ajv/dist/2020.js';
import indexSchema from './schema/index.schema.json';
import languageSchema from './schema/language.schema.json';
import packManifestSchema from './schema/pack-manifest.schema.json';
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

const checkWith =
  <T>(validate: ValidateFunction): ((data: unknown) => V2Check<T>) =>
  (data) =>
    validate(data) ? { valid: true, value: data as T } : { valid: false, issues: (validate.errors ?? []).map(issueOf) };

/** Compiles the three schemas once; the returned functions are pure. */
export function createV2Validator(): V2Validator {
  const ajv = new Ajv2020({ strict: true, allErrors: true });
  return {
    index: checkWith<V2Index>(ajv.compile(indexSchema)),
    languageFile: checkWith<V2LanguageFile>(ajv.compile(languageSchema)),
    packManifest: checkWith<PackManifest>(ajv.compile(packManifestSchema)),
  };
}
