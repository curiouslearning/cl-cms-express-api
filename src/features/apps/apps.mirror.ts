// The schema mirror the previous release reads (spec 017, FR-017 as amended by T022): `apps.schema` holds the active
// version's compiled authoring schema without the `x-cms-ref` annotations. The previous release's Ajv (strict) does not
// register `x-cms-ref`, so it could not compile the schema of a version with reference fields; without the annotation
// the `{ type, id }` reference objects are validated exactly as before by their own keywords. API responses serve the
// active version's full compiled schema.

/** Keywords whose value is a map of name → subschema (the names are data, not keywords). */
const SCHEMA_MAPS = new Set(['properties', 'patternProperties', '$defs', 'definitions', 'dependentSchemas']);
/** Keywords whose value is instance data, never a subschema. */
const DATA_KEYWORDS = new Set(['enum', 'const', 'default', 'examples']);
const REF_KEYWORD = 'x-cms-ref';

const isObject = (value: unknown): value is Record<string, unknown> =>
  typeof value === 'object' && value !== null && !Array.isArray(value);

function strip(schema: unknown): unknown {
  if (Array.isArray(schema)) return schema.map(strip);
  if (!isObject(schema)) return schema;
  const out: Record<string, unknown> = {};
  for (const [key, value] of Object.entries(schema)) {
    if (key === REF_KEYWORD) continue;
    if (SCHEMA_MAPS.has(key) && isObject(value)) {
      out[key] = Object.fromEntries(Object.entries(value).map(([name, sub]) => [name, strip(sub)]));
    } else if (DATA_KEYWORDS.has(key)) {
      out[key] = structuredClone(value);
    } else {
      out[key] = strip(value);
    }
  }
  return out;
}

/** The mirror of a compiled authoring schema: a deep copy without `x-cms-ref` keywords, key order kept. */
export const mirrorSchemaOf = (compiled: Record<string, unknown>): Record<string, unknown> => strip(compiled) as Record<string, unknown>;
