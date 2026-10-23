// Import: JSON Schema 2020-12 → a definition (spec 017, contract §4; research R5). Constructs the definition format
// models are converted; anything else that affects validation keeps its smallest enclosing node as an as-is `raw`
// fragment; pure annotations are dropped. Every such step is a warning. Import never saves.
import { canonicalKinds, JSON_SCHEMA_2020, UUID_PATTERN } from './apps.compile';
import {
  childPointer,
  definitionPointer,
  DEFINITION_FORMAT,
  definitionSchema,
  localRefName,
  PICK_FROM_VALUES,
  problem,
  REFERENCE_KINDS,
  type Definition,
  type Problem,
} from './apps.definition';
import { CMS_REF_KEYWORD, CMS_SOURCE_KEYWORD, compileSchema, SCHEMA_VERSION_KEYWORD } from './apps.json-schema';

type JsonObject = Record<string, unknown>;
/** A node as the importer builds it (validated by the definition schema at the end). */
type Node = JsonObject;

export type ImportOutcome = { ok: true; definition: Definition; warnings: Problem[] } | { ok: false; reason: string };

/** Annotations that never affect validation and that the format does not model: dropped with a warning. */
const DROPPED_ANNOTATIONS = ['examples', '$comment', 'deprecated', 'readOnly', 'writeOnly'];

const isObject = (value: unknown): value is JsonObject => typeof value === 'object' && value !== null && !Array.isArray(value);
const isCount = (value: unknown): boolean => typeof value === 'number' && Number.isInteger(value) && value >= 0;
const isInteger = (value: unknown): boolean => typeof value === 'number' && Number.isInteger(value);
const isNumber = (value: unknown): boolean => typeof value === 'number' && Number.isFinite(value);
const isScalar = (value: unknown): value is string | number | boolean =>
  typeof value === 'string' || typeof value === 'boolean' || isNumber(value);
const sameJson = (a: unknown, b: unknown): boolean => JSON.stringify(a) === JSON.stringify(b);

/** The keys a converted node may hold besides the ones its form uses. */
const ANNOTATION_KEYS = ['title', 'description', ...DROPPED_ANNOTATIONS, CMS_SOURCE_KEYWORD];

/** Optional keys with the type the definition format requires; a key of the wrong type leaves the node unmodelled. */
type Expect = Record<string, (value: unknown) => boolean>;

class Importer {
  readonly warnings: Problem[] = [];

  private warn(code: string, message: string, path: string | undefined, at: string): void {
    this.warnings.push(problem(code, 'warning', message, { path, at }));
  }

  /** `title`, `description` and `x-cms-source`, plus the warnings for what is dropped. */
  private annotations(schema: JsonObject, path: string | undefined, at: string, withSource: boolean): JsonObject {
    const out: JsonObject = {};
    const dropped: string[] = DROPPED_ANNOTATIONS.filter((key) => key in schema);
    const title = schema['title'];
    if (title !== undefined) {
      if (typeof title === 'string' && title.length >= 1 && title.length <= 200) out['title'] = title;
      else dropped.push('title (not 1–200 characters)');
    }
    const description = schema['description'];
    if (description !== undefined) {
      if (typeof description === 'string' && description.length >= 1 && description.length <= 2000) out['description'] = description;
      else dropped.push('description (not 1–2000 characters)');
    }
    const source = schema[CMS_SOURCE_KEYWORD];
    if (source !== undefined) {
      if (!withSource) dropped.push(`${CMS_SOURCE_KEYWORD} (only strings and definition references take picker hints)`);
      else {
        const values = typeof source === 'string' ? [source] : Array.isArray(source) ? source : [];
        const known = [...new Set(values.filter((v): v is (typeof PICK_FROM_VALUES)[number] => (PICK_FROM_VALUES as readonly unknown[]).includes(v)))];
        const unknown = values.filter((v) => !(PICK_FROM_VALUES as readonly unknown[]).includes(v));
        if (unknown.length > 0 || (typeof source !== 'string' && !Array.isArray(source))) {
          dropped.push(`${CMS_SOURCE_KEYWORD} value${unknown.length === 1 ? '' : 's'} ${JSON.stringify(unknown.length > 0 ? unknown : source)}`);
        }
        if (known.length > 0) out['pickFrom'] = known;
      }
    }
    if (dropped.length > 0) this.warn('IMPORT_DROPPED_ANNOTATION', `Dropped the annotation${dropped.length === 1 ? '' : 's'} ${dropped.join(', ')}`, path, at);
    return out;
  }

  /** Keys outside `allowed` (and the annotations), and keys of `allowed` whose value has the wrong type. */
  private unmodelled(schema: JsonObject, allowed: Expect): string[] {
    const extra = Object.keys(schema).filter((key) => !(key in allowed) && !ANNOTATION_KEYS.includes(key));
    const wrong = Object.entries(allowed)
      .filter(([key, ok]) => key in schema && !ok(schema[key]))
      .map(([key]) => key);
    return [...extra, ...wrong];
  }

  private raw(schema: JsonObject, reason: string, path: string | undefined, at: string): Node {
    this.warn('IMPORTED_AS_RAW', `Kept as an as-is fragment: ${reason}`, path, at);
    return { type: 'raw', schema };
  }

  private rawFor(schema: JsonObject, keywords: string[], path: string | undefined, at: string): Node {
    return this.raw(schema, `the builder does not model ${keywords.map((k) => `"${k}"`).join(', ')}`, path, at);
  }

  /** Adds the modelled optional keys in the definition format's order. */
  private static copy(schema: JsonObject, node: Node, keys: readonly string[]): Node {
    for (const key of keys) if (schema[key] !== undefined) node[key] = schema[key];
    return node;
  }

  /** Converts a subschema to a node, or undefined when it is not an object (a boolean schema). */
  convert(schema: unknown, path: string | undefined, at: string): Node | undefined {
    if (!isObject(schema)) return undefined;
    const s = schema;
    const typeOf = s['type'];

    if ('$ref' in s) {
      const name = localRefName(s['$ref']);
      const extra = this.unmodelled(s, { $ref: () => true });
      if (name === undefined || extra.length > 0) {
        return this.raw(s, name === undefined ? 'a $ref that is not "#/$defs/<name>"' : `a $ref with the siblings ${extra.map((k) => `"${k}"`).join(', ')}`, path, at);
      }
      return { type: 'ref', ...this.annotations(s, path, at, true), definition: name };
    }

    if (CMS_REF_KEYWORD in s) return this.reference(s, path, at);

    if ('enum' in s || 'const' in s) {
      const values: unknown = 'const' in s ? [s['const']] : s['enum'];
      const extra = this.unmodelled(s, { [('const' in s ? 'const' : 'enum')]: () => true, type: () => true, default: isScalar });
      if (!Array.isArray(values) || !values.every(isScalar) || ('enum' in s && 'const' in s)) {
        return this.raw(s, 'enum values the builder does not model (null, objects or arrays)', path, at);
      }
      if (extra.length > 0) return this.rawFor(s, extra, path, at);
      if (typeOf !== undefined && !values.every((v) => matchesType(v, typeOf))) {
        return this.raw(s, `"type" ${JSON.stringify(typeOf)} next to enum values of other types`, path, at);
      }
      return Importer.copy(s, { type: 'enum', ...this.annotations(s, path, at, false), values }, ['default']);
    }

    if ('anyOf' in s) return this.union(s, path, at);

    switch (typeOf) {
      case 'string': {
        const extra = this.unmodelled(s, { type: () => true, minLength: isCount, maxLength: isCount, pattern: (v) => typeof v === 'string', default: (v) => typeof v === 'string' });
        if (extra.length > 0) return this.rawFor(s, extra, path, at);
        return Importer.copy(s, { type: 'string', ...this.annotations(s, path, at, true) }, ['minLength', 'maxLength', 'pattern', 'default']);
      }
      case 'integer':
      case 'number': {
        const check = typeOf === 'integer' ? isInteger : isNumber;
        const extra = this.unmodelled(s, { type: () => true, minimum: check, maximum: check, default: check });
        if (extra.length > 0) return this.rawFor(s, extra, path, at);
        return Importer.copy(s, { type: typeOf, ...this.annotations(s, path, at, false) }, ['minimum', 'maximum', 'default']);
      }
      case 'boolean': {
        const extra = this.unmodelled(s, { type: () => true, default: (v) => typeof v === 'boolean' });
        if (extra.length > 0) return this.rawFor(s, extra, path, at);
        return Importer.copy(s, { type: 'boolean', ...this.annotations(s, path, at, false) }, ['default']);
      }
      case 'object':
        return this.object(s, path, at);
      case 'array': {
        const extra = this.unmodelled(s, { type: () => true, items: isObject, minItems: isCount, maxItems: isCount });
        if (extra.length > 0 || !('items' in s)) return this.rawFor(s, extra.length > 0 ? extra : ['an array without "items"'], path, at);
        const items = this.convert(s['items'], path === undefined ? undefined : childPointer(path, '[]'), `${at}/items`);
        if (!items) return this.rawFor(s, ['items'], path, at);
        const node: Node = { type: 'array', ...this.annotations(s, path, at, false), items };
        return Importer.copy(s, node, ['minItems', 'maxItems']);
      }
      default:
        return this.raw(s, typeOf === undefined ? 'a subschema without a single "type"' : `the "type" ${JSON.stringify(typeOf)}`, path, at);
    }
  }

  private object(s: JsonObject, path: string | undefined, at: string): Node {
    const additional = s['additionalProperties'];
    const properties = s['properties'] ?? {};
    const required = s['required'] ?? [];
    const extra = this.unmodelled(s, {
      type: () => true,
      properties: isObject,
      required: (v) => Array.isArray(v) && v.every((k) => typeof k === 'string'),
      additionalProperties: (v) => v === false || isObject(v),
    });
    if (extra.length > 0) return this.rawFor(s, extra, path, at);
    if (additional === undefined) return this.raw(s, 'an open object (no "additionalProperties")', path, at);
    if (!isObject(properties) || !Array.isArray(required)) return this.rawFor(s, ['properties'], path, at);
    const undeclared = required.filter((k) => typeof k !== 'string' || !(k in properties));
    if (undeclared.length > 0) return this.raw(s, `"required" names undeclared keys ${JSON.stringify(undeclared)}`, path, at);
    const fields: Node[] = [];
    for (const [i, [key, value]] of Object.entries(properties).entries()) {
      const node = this.convert(value, path === undefined ? undefined : childPointer(path, key), `${at}/fields/${String(i)}/node`);
      if (!node) return this.raw(s, `the property ${JSON.stringify(key)} is a boolean schema`, path, at);
      fields.push({ key, required: required.includes(key), node });
    }
    const annotations = this.annotations(s, path, at, false);
    if (additional === false) return { type: 'object', ...annotations, fields };
    const values = this.convert(additional, path === undefined ? undefined : childPointer(path, '{}'), `${at}/values`);
    if (!values) return this.rawFor(s, ['additionalProperties'], path, at);
    return { type: 'map', ...annotations, values, fields };
  }

  private union(s: JsonObject, path: string | undefined, at: string): Node {
    const extra = this.unmodelled(s, { anyOf: Array.isArray, default: isScalar });
    const options = s['anyOf'];
    if (extra.length > 0) return this.rawFor(s, extra, path, at);
    if (!Array.isArray(options) || options.length < 2 || options.length > 4) return this.raw(s, 'an anyOf that is not 2–4 primitive options', path, at);
    const converted: Node[] = [];
    for (const option of options) {
      if (!isObject(option)) return this.raw(s, 'an anyOf with a boolean schema', path, at);
      const type = option['type'];
      const allowed: Expect =
        type === 'string'
          ? { type: () => true, minLength: isCount, maxLength: isCount, pattern: (v) => typeof v === 'string' }
          : type === 'integer'
            ? { type: () => true, minimum: isInteger, maximum: isInteger }
            : type === 'number'
              ? { type: () => true, minimum: isNumber, maximum: isNumber }
              : type === 'boolean'
                ? { type: () => true }
                : {};
      const bad = Object.keys(option).filter((key) => !(key in allowed) || !(allowed[key]?.(option[key]) ?? false));
      if (Object.keys(allowed).length === 0 || bad.length > 0) return this.raw(s, 'an anyOf whose options are not plain primitives', path, at);
      converted.push(Importer.copy(option, { type }, ['minLength', 'maxLength', 'pattern', 'minimum', 'maximum']));
    }
    if (new Set(converted.map((o) => o['type'])).size !== converted.length) return this.raw(s, 'an anyOf with two options of one type', path, at);
    return Importer.copy(s, { type: 'union', ...this.annotations(s, path, at, false), options: converted }, ['default']);
  }

  /** An authoring reference exported by the CMS (contract §5.1), back to a reference node. */
  private reference(s: JsonObject, path: string | undefined, at: string): Node {
    const kinds = s[CMS_REF_KEYWORD];
    const properties = s['properties'];
    const extra = this.unmodelled(s, { type: () => true, [CMS_REF_KEYWORD]: () => true, required: () => true, additionalProperties: () => true, properties: () => true });
    const valid =
      extra.length === 0 &&
      Array.isArray(kinds) &&
      kinds.length > 0 &&
      kinds.every((k) => (REFERENCE_KINDS as readonly unknown[]).includes(k)) &&
      s['type'] === 'object' &&
      s['additionalProperties'] === false &&
      sameJson(s['required'], ['type', 'id']) &&
      isObject(properties) &&
      sameJson(Object.keys(properties), ['type', 'id']) &&
      sameJson(properties['type'], { enum: canonicalKinds(kinds as string[]) }) &&
      sameJson(properties['id'], { type: 'string', pattern: UUID_PATTERN }) &&
      sameJson(kinds, canonicalKinds(kinds as string[]));
    if (!valid) return this.raw(s, `an "${CMS_REF_KEYWORD}" object that is not the CMS's reference shape`, path, at);
    return { type: 'reference', ...this.annotations(s, path, at, false), to: kinds };
  }
}

const matchesType = (value: string | number | boolean, type: unknown): boolean =>
  (type === 'string' && typeof value === 'string') ||
  (type === 'boolean' && typeof value === 'boolean') ||
  (type === 'number' && typeof value === 'number') ||
  (type === 'integer' && typeof value === 'number' && Number.isInteger(value));

/** Imports a JSON Schema 2020-12 document (contract §4). Refused with a reason when it cannot be imported. */
export function importJsonSchema(schema: unknown): ImportOutcome {
  if (!isObject(schema)) return { ok: false, reason: 'the schema must be a JSON object' };
  const dialect = schema['$schema'];
  if (dialect !== undefined && dialect !== JSON_SCHEMA_2020) {
    return { ok: false, reason: `only JSON Schema 2020-12 can be imported ("$schema" is ${JSON.stringify(dialect)})` };
  }
  try {
    compileSchema(schema);
  } catch (error: unknown) {
    return { ok: false, reason: `the schema does not compile: ${error instanceof Error ? error.message : String(error)}` };
  }
  const importer = new Importer();
  const { $schema: _dialect, $id: id, $defs: defs, [SCHEMA_VERSION_KEYWORD]: version, ...rootSchema } = schema;
  if (id !== undefined) importer.warnings.push(problem('IMPORT_DROPPED_ANNOTATION', 'warning', 'Dropped the top-level "$id" (the CMS identifies schemas by app and version)', { at: '/root' }));
  const root = importer.convert(rootSchema, '', '/root');
  if (root?.['type'] !== 'object' && root?.['type'] !== 'map') {
    return { ok: false, reason: 'its root does not map to an object or a map (it needs "type": "object" and "additionalProperties")' };
  }
  const definitions: JsonObject = {};
  if (isObject(defs)) {
    for (const [name, value] of Object.entries(defs)) {
      const node = importer.convert(value, undefined, definitionPointer(name));
      if (!node) return { ok: false, reason: `the definition ${JSON.stringify(name)} is a boolean schema` };
      definitions[name] = node;
    }
  }
  const parsed = definitionSchema.safeParse({
    format: DEFINITION_FORMAT,
    schemaVersion: typeof version === 'string' ? version : '',
    root,
    definitions,
  });
  if (!parsed.success) {
    // Every converted node is built to the format; this is a safety net.
    return { ok: false, reason: `the converted definition is not valid: ${parsed.error.issues[0]?.message ?? 'unknown problem'}` };
  }
  return { ok: true, definition: parsed.data, warnings: importer.warnings };
}
