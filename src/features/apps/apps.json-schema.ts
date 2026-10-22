// JSON Schema checks for app schemas and content documents (spec 010, research R1–R3).
import { createHash } from 'node:crypto';
import type { ErrorObject, ValidateFunction } from 'ajv';
// The explicit `.js` lets Node's ES module loader find the file (ajv has no `exports` map).
import Ajv2020 from 'ajv/dist/2020.js';

/** The top-level keyword holding an app schema's version (contract §1). */
export const SCHEMA_VERSION_KEYWORD = 'x-schema-version';
/**
 * Annotation telling the CMS where a string field's value can be picked from (contract v3 §5: "grapheme", "word",
 * "audio" or a list of them). Registered without a validate function: it never affects validation, any value is fine.
 */
export const CMS_SOURCE_KEYWORD = 'x-cms-source';
/**
 * Marks a strict reference field in an authoring schema (spec 017, contract §5.1): the kinds it allows. Registered
 * without a validate function, like `x-cms-source`: the reference's shape is validated by its own keywords.
 */
export const CMS_REF_KEYWORD = 'x-cms-ref';
/** At most this many problems are listed for an invalid document; the total is kept. */
export const MAX_CONTENT_ISSUES = 50;
/** Default number of compiled validators kept in memory. */
export const DEFAULT_VALIDATOR_CACHE_SIZE = 50;

/** One problem in a content document: a JSON Pointer (`/` for the root) and Ajv's message. */
export interface ContentIssue {
  path: string;
  message: string;
}

export type SchemaCheck =
  | { ok: true; version: string; validate: ValidateFunction }
  | { ok: false; message: string };

export type ContentCheck = { valid: true } | { valid: false; total: number; issues: ContentIssue[] };

const isObject = (value: unknown): value is Record<string, unknown> =>
  typeof value === 'object' && value !== null && !Array.isArray(value);

/**
 * Compiles a schema with a fresh Ajv instance: Ajv registers schemas under their `$id`, so a shared instance would
 * refuse two apps (or two versions) using the same one. Throws when the schema does not compile.
 */
export function compileSchema(schema: Record<string, unknown>): ValidateFunction {
  const ajv = new Ajv2020({ strict: true, allErrors: true });
  ajv.addKeyword({ keyword: SCHEMA_VERSION_KEYWORD, schemaType: 'string' });
  ajv.addKeyword({ keyword: CMS_SOURCE_KEYWORD });
  ajv.addKeyword({ keyword: CMS_REF_KEYWORD });
  return ajv.compile(schema);
}

/** Whether an app schema is usable: a JSON object with a non-empty string `x-schema-version` that compiles. */
export function checkSchema(schema: unknown): SchemaCheck {
  if (!isObject(schema)) return { ok: false, message: 'The schema must be a JSON object' };
  const version = schema[SCHEMA_VERSION_KEYWORD];
  if (typeof version !== 'string' || version.trim() === '') {
    return { ok: false, message: `The schema must have a non-empty string "${SCHEMA_VERSION_KEYWORD}"` };
  }
  try {
    return { ok: true, version, validate: compileSchema(schema) };
  } catch (error: unknown) {
    return { ok: false, message: `The schema does not compile: ${error instanceof Error ? error.message : String(error)}` };
  }
}

const issueOf = ({ instancePath, keyword, params, message }: ErrorObject): ContentIssue => {
  const extra: unknown = keyword === 'additionalProperties' ? (params as Record<string, unknown>)['additionalProperty'] : undefined;
  return {
    path: instancePath === '' ? '/' : instancePath,
    message: typeof extra === 'string' ? `must NOT have additional property "${extra}"` : (message ?? 'is invalid'),
  };
};

/** Runs a compiled validator; problems are listed in Ajv's order, at most `max` (default MAX_CONTENT_ISSUES). */
export function validateWith(validate: ValidateFunction, data: unknown, max = MAX_CONTENT_ISSUES): ContentCheck {
  if (validate(data)) return { valid: true };
  const errors = validate.errors ?? [];
  return { valid: false, total: errors.length, issues: errors.slice(0, max).map(issueOf) };
}

/** What the cache needs to know about an app. */
export interface SchemaOwner {
  id: string;
  /** The active schema version (spec 017): part of the cache key. */
  activeSchemaId?: string | null;
  schemaVersion: string;
  schema: Record<string, unknown>;
}

export interface ValidatorCache {
  /**
   * Validates a document against the app's current schema, listing at most `max` problems (default
   * MAX_CONTENT_ISSUES). Throws if a stored schema no longer compiles.
   */
  validate: (app: SchemaOwner, data: unknown, max?: number) => ContentCheck;
}

export interface ValidatorCacheOptions {
  /** Most validators kept (least recently used evicted first). */
  max?: number;
  compile?: (schema: Record<string, unknown>) => ValidateFunction;
}

/**
 * Compiled validators keyed by app id, active schema version (spec 017), schema version and a hash of the schema
 * text: an admin may change a schema without bumping its version, and each server instance has its own cache
 * (research R2).
 */
export function createValidatorCache({
  max = DEFAULT_VALIDATOR_CACHE_SIZE,
  compile = compileSchema,
}: ValidatorCacheOptions = {}): ValidatorCache {
  const validators = new Map<string, ValidateFunction>();

  const validatorFor = ({ id, activeSchemaId, schemaVersion, schema }: SchemaOwner): ValidateFunction => {
    const hash = createHash('sha256').update(JSON.stringify(schema)).digest('hex');
    const key = `${id}\u0000${activeSchemaId ?? ''}\u0000${schemaVersion}\u0000${hash}`;
    const cached = validators.get(key);
    if (cached) {
      // Most recently used last.
      validators.delete(key);
      validators.set(key, cached);
      return cached;
    }
    let compiled: ValidateFunction;
    try {
      compiled = compile(schema);
    } catch (error: unknown) {
      throw new Error(
        `The stored schema of app ${id} does not compile: ${error instanceof Error ? error.message : String(error)}`,
        { cause: error },
      );
    }
    validators.set(key, compiled);
    while (validators.size > max) {
      const oldest = validators.keys().next().value;
      if (oldest === undefined) break;
      validators.delete(oldest);
    }
    return compiled;
  };

  return { validate: (app, data, max) => validateWith(validatorFor(app), data, max) };
}
