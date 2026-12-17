// The CMS-native schema definition (`cms-definition/1`, contract §2) and its structural checks (contract §7.1,
// spec 017 research R2, R8). The Zod schema checks shapes and limits (a 400 on failure); `checkStructure` checks the
// rules Zod cannot express, each a Problem with a code.
import { z } from 'zod';

export const DEFINITION_FORMAT = 'cms-definition/1';
/** Contract §2.2 and FR-018. */
export const MAX_NODES = 5000;
export const MAX_DEFINITIONS = 200;
export const MAX_KEY_LENGTH = 200;
export const MAX_ENUM_VALUES = 500;
export const MIN_UNION_OPTIONS = 2;
export const MAX_UNION_OPTIONS = 4;

/** Semantic version `MAJOR.MINOR.PATCH[-pre]` (contract §2.1). */
export const SEMVER_PATTERN = /^(0|[1-9]\d*)\.(0|[1-9]\d*)\.(0|[1-9]\d*)(-[0-9A-Za-z.-]+)?$/;
/** Definition names (contract §2.1); excludes the reserved `cms-` prefix by construction. */
export const DEFINITION_NAME_PATTERN = /^[A-Za-z][A-Za-z0-9_]{0,63}$/;
/** The kinds a reference field may allow, in canonical order (contract §5.1; syllable and sentence: Git Issue #114). */
export const REFERENCE_KINDS = ['grapheme', 'word', 'sound', 'syllable', 'sentence'] as const;
export type ReferenceKind = (typeof REFERENCE_KINDS)[number];
export const isReferenceKind = (kind: string): kind is ReferenceKind => (REFERENCE_KINDS as readonly string[]).includes(kind);
/** Picker hints on free-text strings (contract §2.4). */
export const PICK_FROM_VALUES = ['grapheme', 'word', 'audio'] as const;

const title = z.string().min(1).max(200);
const description = z.string().min(1).max(2000);
const count = z.number().int().min(0);
const integer = z.number().int();
const number = z.number();
const pickFrom = z.array(z.enum(PICK_FROM_VALUES));
const scalar = z.union([z.string(), z.number(), z.boolean()]);

const stringNode = z
  .object({
    type: z.literal('string'),
    title: title.optional(),
    description: description.optional(),
    minLength: count.optional(),
    maxLength: count.optional(),
    pattern: z.string().optional(),
    default: z.string().optional(),
    pickFrom: pickFrom.optional(),
  })
  .strict();

const integerNode = z
  .object({
    type: z.literal('integer'),
    title: title.optional(),
    description: description.optional(),
    minimum: integer.optional(),
    maximum: integer.optional(),
    default: integer.optional(),
  })
  .strict();

const numberNode = z
  .object({
    type: z.literal('number'),
    title: title.optional(),
    description: description.optional(),
    minimum: number.optional(),
    maximum: number.optional(),
    default: number.optional(),
  })
  .strict();

const booleanNode = z
  .object({
    type: z.literal('boolean'),
    title: title.optional(),
    description: description.optional(),
    default: z.boolean().optional(),
  })
  .strict();

const enumNode = z
  .object({
    type: z.literal('enum'),
    title: title.optional(),
    description: description.optional(),
    values: z.array(scalar),
    default: scalar.optional(),
  })
  .strict();

const referenceNode = z
  .object({
    type: z.literal('reference'),
    title: title.optional(),
    description: description.optional(),
    to: z.array(z.string()),
  })
  .strict();

const unionOption = z.discriminatedUnion('type', [
  z
    .object({
      type: z.literal('string'),
      minLength: count.optional(),
      maxLength: count.optional(),
      pattern: z.string().optional(),
    })
    .strict(),
  z.object({ type: z.literal('integer'), minimum: integer.optional(), maximum: integer.optional() }).strict(),
  z.object({ type: z.literal('number'), minimum: number.optional(), maximum: number.optional() }).strict(),
  z.object({ type: z.literal('boolean') }).strict(),
]);

const unionNode = z
  .object({
    type: z.literal('union'),
    title: title.optional(),
    description: description.optional(),
    options: z.array(unionOption),
    default: scalar.optional(),
  })
  .strict();

const refNode = z
  .object({
    type: z.literal('ref'),
    title: title.optional(),
    description: description.optional(),
    definition: z.string(),
    pickFrom: pickFrom.optional(),
  })
  .strict();

const jsonObject = z.record(z.string(), z.unknown());

const rawNode = z.object({ type: z.literal('raw'), schema: jsonObject }).strict();

const field = z
  .object({
    key: z.string(),
    required: z.boolean().default(false),
    get node() {
      return definitionNode;
    },
  })
  .strict();

const objectNode = z
  .object({
    type: z.literal('object'),
    title: title.optional(),
    description: description.optional(),
    get fields() {
      return z.array(field);
    },
  })
  .strict();

const mapNode = z
  .object({
    type: z.literal('map'),
    title: title.optional(),
    description: description.optional(),
    get values() {
      return definitionNode;
    },
    get fields() {
      return z.array(field).default([]);
    },
  })
  .strict();

const arrayNode = z
  .object({
    type: z.literal('array'),
    title: title.optional(),
    description: description.optional(),
    get items() {
      return definitionNode;
    },
    minItems: count.optional(),
    maxItems: count.optional(),
  })
  .strict();

export type StringNode = z.infer<typeof stringNode>;
export type IntegerNode = z.infer<typeof integerNode>;
export type NumberNode = z.infer<typeof numberNode>;
export type BooleanNode = z.infer<typeof booleanNode>;
export type EnumNode = z.infer<typeof enumNode>;
export type ReferenceNode = z.infer<typeof referenceNode>;
export type UnionOption = z.infer<typeof unionOption>;
export type UnionNode = z.infer<typeof unionNode>;
export type RefNode = z.infer<typeof refNode>;
export type RawNode = z.infer<typeof rawNode>;
export type Field = z.infer<typeof field>;
export type ObjectNode = z.infer<typeof objectNode>;
export type MapNode = z.infer<typeof mapNode>;
export type ArrayNode = z.infer<typeof arrayNode>;
export const definitionNode = z.discriminatedUnion('type', [
  stringNode,
  integerNode,
  numberNode,
  booleanNode,
  enumNode,
  objectNode,
  mapNode,
  arrayNode,
  referenceNode,
  unionNode,
  refNode,
  rawNode,
]);

/** A whole definition document (contract §2.1). */
export const definitionSchema = z
  .object({
    format: z.literal(DEFINITION_FORMAT),
    schemaVersion: z.string(),
    root: z.discriminatedUnion('type', [objectNode, mapNode]),
    definitions: z.record(z.string(), definitionNode).default({}),
  })
  .strict();

export type DefinitionNode = z.infer<typeof definitionNode>;
export type Definition = z.infer<typeof definitionSchema>;
export type DefinitionInput = z.input<typeof definitionSchema>;

// Problems -----------------------------------------------------------------------------------------------------------

export type Severity = 'error' | 'warning' | 'strong-warning';

/** A definition error or warning (contract §7.1). */
export interface Problem {
  code: string;
  severity: Severity;
  message: string;
  /** Instance path template (contract §3.2); absent when not tied to an instance location. */
  path?: string;
  /** JSON Pointer into the definition document of the node concerned. */
  at?: string;
  /** Depth problems only. */
  depth?: number;
}

/** A problem; `path` and `at` are left out when undefined (exact optional properties). */
export function problem(
  code: string,
  severity: Severity,
  message: string,
  where: { path?: string | undefined; at?: string | undefined; depth?: number | undefined } = {},
): Problem {
  const result: Problem = { code, severity, message };
  if (where.path !== undefined) result.path = where.path;
  if (where.at !== undefined) result.at = where.at;
  if (where.depth !== undefined) result.depth = where.depth;
  return result;
}

/** Errors first, each group in its original (pre-order) order. */
export const errorsFirst = (problems: readonly Problem[]): { errors: Problem[]; warnings: Problem[] } => ({
  errors: problems.filter((p) => p.severity === 'error'),
  warnings: problems.filter((p) => p.severity !== 'error'),
});

// JSON Pointers (RFC 6901) -------------------------------------------------------------------------------------------

/** One key as a pointer segment: `~` → `~0`, `/` → `~1`. */
export const escapeKey = (key: string): string => key.replaceAll('~', '~0').replaceAll('/', '~1');

/** `base` plus one segment: a key, an index, or a template marker (`[]`, `{}`). */
export const childPointer = (base: string, segment: string | number): string =>
  `${base}/${typeof segment === 'number' ? String(segment) : escapeKey(segment)}`;

/** Where a named definition sits in the definition document. */
export const definitionPointer = (name: string): string => childPointer('/definitions', name);

/** The definition name of a local raw `$ref` (`#/$defs/<name>`), or undefined. */
export const localRefName = (value: unknown): string | undefined => {
  if (typeof value !== 'string' || !value.startsWith('#/$defs/')) return undefined;
  const rest = value.slice('#/$defs/'.length);
  if (rest === '' || rest.includes('/')) return undefined;
  return rest.replaceAll('~1', '/').replaceAll('~0', '~');
};

// Walking ------------------------------------------------------------------------------------------------------------

/** A node and where it sits: its instance path (absent inside named definitions) and its definition pointer. */
export interface Located {
  node: DefinitionNode;
  path: string | undefined;
  at: string;
}

/** The node's direct children, in pre-order (fields in order, then a map's values, then an array's items). */
export function childrenOf({ node, path, at }: Located): Located[] {
  const under = (segment: string): string | undefined => (path === undefined ? undefined : childPointer(path, segment));
  switch (node.type) {
    case 'object':
      return node.fields.map((f, i) => ({ node: f.node, path: under(f.key), at: `${at}/fields/${String(i)}/node` }));
    case 'map':
      return [
        ...node.fields.map((f, i) => ({ node: f.node, path: under(f.key), at: `${at}/fields/${String(i)}/node` })),
        { node: node.values, path: under('{}'), at: `${at}/values` },
      ];
    case 'array':
      return [{ node: node.items, path: under('[]'), at: `${at}/items` }];
    default:
      return [];
  }
}

/** Every node of the definition document, in pre-order: the root's tree, then each named definition's. */
export function allNodes(definition: Definition): Located[] {
  const out: Located[] = [];
  const visit = (located: Located): void => {
    out.push(located);
    for (const child of childrenOf(located)) visit(child);
  };
  visit({ node: definition.root, path: '', at: '/root' });
  for (const [name, node] of Object.entries(definition.definitions)) visit({ node, path: undefined, at: definitionPointer(name) });
  return out;
}

/** Calls `visit` for every object in a raw fragment (the fragment itself included), with its pointer. */
export function forEachRawObject(schema: unknown, at: string, visit: (value: Record<string, unknown>, at: string) => void): void {
  if (Array.isArray(schema)) {
    schema.forEach((item, i) => {
      forEachRawObject(item, `${at}/${String(i)}`, visit);
    });
    return;
  }
  if (typeof schema !== 'object' || schema === null) return;
  const record = schema as Record<string, unknown>;
  visit(record, at);
  for (const [key, value] of Object.entries(record)) forEachRawObject(value, childPointer(at, key), visit);
}

/** The named definitions a node uses directly: its `ref`, or the local `$ref`s of a raw fragment. */
export function namesUsedBy(node: DefinitionNode): string[] {
  if (node.type === 'ref') return [node.definition];
  if (node.type !== 'raw') return [];
  const names: string[] = [];
  forEachRawObject(node.schema, '', (value) => {
    const name = localRefName(value['$ref']);
    if (name !== undefined) names.push(name);
  });
  return names;
}

/** The node a `ref` chain ends at (itself when not a ref); undefined for an unknown or cyclic chain. */
export function resolveRef(definition: Definition, node: DefinitionNode): DefinitionNode | undefined {
  const seen = new Set<string>();
  let current: DefinitionNode | undefined = node;
  while (current?.type === 'ref') {
    if (seen.has(current.definition)) return undefined;
    seen.add(current.definition);
    current = definition.definitions[current.definition];
  }
  return current;
}

// Structural checks (contract §7.1) ----------------------------------------------------------------------------------

/** U+0000–U+001F and U+007F (contract §2.3). */
const hasControlCharacter = (key: string): boolean => {
  for (let i = 0; i < key.length; i += 1) {
    const code = key.charCodeAt(i);
    if (code <= 0x1f || code === 0x7f) return true;
  }
  return false;
};

const duplicates = <T>(values: readonly T[], key: (value: T) => string = (v) => JSON.stringify(v)): T[] => {
  const seen = new Set<string>();
  const repeated: T[] = [];
  for (const value of values) {
    const k = key(value);
    if (seen.has(k)) repeated.push(value);
    seen.add(k);
  }
  return repeated;
};

const range = (
  what: string,
  min: number | undefined,
  max: number | undefined,
  located: { path: string | undefined; at: string },
): Problem[] =>
  min !== undefined && max !== undefined && min > max
    ? [problem('RANGE_INVALID', 'error', `${what}: the minimum (${String(min)}) is above the maximum (${String(max)})`, located)]
    : [];

const pickFromProblems = (values: readonly string[] | undefined, where: { path: string | undefined; at: string }): Problem[] => {
  if (values === undefined) return [];
  if (values.length === 0) return [problem('PICK_FROM_INVALID', 'error', 'pickFrom must list at least one source', where)];
  const repeated = duplicates(values);
  return repeated.length > 0
    ? [problem('PICK_FROM_INVALID', 'error', `pickFrom lists "${String(repeated[0])}" more than once`, where)]
    : [];
};

/** The node's own rule problems (not its children's). */
function nodeProblems(definition: Definition, { node, path, at }: Located): Problem[] {
  const where = { path, at };
  const out: Problem[] = [];
  switch (node.type) {
    case 'string':
      out.push(...range('Length', node.minLength, node.maxLength, where), ...pickFromProblems(node.pickFrom, where));
      break;
    case 'integer':
    case 'number':
      out.push(...range('Value', node.minimum, node.maximum, where));
      break;
    case 'array':
      out.push(...range('Items', node.minItems, node.maxItems, where));
      break;
    case 'enum': {
      if (node.values.length === 0) out.push(problem('ENUM_INVALID', 'error', 'An enum needs at least one value', where));
      else if (node.values.length > MAX_ENUM_VALUES) {
        out.push(problem('ENUM_INVALID', 'error', `An enum has at most ${String(MAX_ENUM_VALUES)} values`, where));
      }
      const repeated = duplicates(node.values);
      if (repeated.length > 0) {
        out.push(problem('ENUM_INVALID', 'error', `The enum value ${JSON.stringify(repeated[0])} is listed more than once`, where));
      }
      break;
    }
    case 'union': {
      if (node.options.length < MIN_UNION_OPTIONS || node.options.length > MAX_UNION_OPTIONS) {
        out.push(
          problem(
            'UNION_INVALID',
            'error',
            `A union has ${String(MIN_UNION_OPTIONS)} to ${String(MAX_UNION_OPTIONS)} options (this one has ${String(node.options.length)})`,
            where,
          ),
        );
      }
      const repeated = duplicates(node.options.map((o) => o.type));
      if (repeated.length > 0) {
        out.push(problem('UNION_INVALID', 'error', `The union has more than one "${String(repeated[0])}" option`, where));
      }
      node.options.forEach((option, i) => {
        const optionWhere = { path, at: `${at}/options/${String(i)}` };
        if (option.type === 'string') out.push(...range('Length', option.minLength, option.maxLength, optionWhere));
        if (option.type === 'integer' || option.type === 'number') {
          out.push(...range('Value', option.minimum, option.maximum, optionWhere));
        }
      });
      break;
    }
    case 'reference': {
      if (node.to.length === 0) out.push(problem('REFERENCE_TYPES_INVALID', 'error', 'A reference must allow at least one kind', where));
      const unknown = node.to.filter((kind) => !(REFERENCE_KINDS as readonly string[]).includes(kind));
      if (unknown.length > 0) {
        out.push(
          problem(
            'REFERENCE_TYPES_INVALID',
            'error',
            `Unknown reference kind "${String(unknown[0])}" (allowed: ${REFERENCE_KINDS.join(', ')})`,
            where,
          ),
        );
      }
      const repeated = duplicates(node.to);
      if (repeated.length > 0) {
        out.push(problem('REFERENCE_TYPES_INVALID', 'error', `The reference kind "${String(repeated[0])}" is listed more than once`, where));
      }
      break;
    }
    case 'ref': {
      const target = definition.definitions[node.definition];
      if (target === undefined) {
        out.push(problem('DEFINITION_UNKNOWN', 'error', `No definition named "${node.definition}"`, where));
        break;
      }
      out.push(...pickFromProblems(node.pickFrom, where));
      if (node.pickFrom !== undefined && resolveRef(definition, node)?.type !== 'string') {
        out.push(
          problem('PICK_FROM_INVALID', 'error', `pickFrom needs a string, and the definition "${node.definition}" is not one`, where),
        );
      }
      break;
    }
    case 'raw':
      forEachRawObject(node.schema, `${at}/schema`, (value, valueAt) => {
        const ref = value['$ref'];
        const name = localRefName(ref);
        if (name !== undefined && definition.definitions[name] === undefined) {
          out.push(problem('DEFINITION_UNKNOWN', 'error', `No definition named "${name}" (from ${String(ref)})`, { path, at: valueAt }));
        }
      });
      break;
    case 'object':
    case 'map': {
      const seen = new Set<string>();
      node.fields.forEach((f, i) => {
        const fieldWhere = { path: path === undefined ? undefined : childPointer(path, f.key), at: `${at}/fields/${String(i)}` };
        if (f.key.length === 0) out.push(problem('KEY_INVALID', 'error', 'A key cannot be empty', fieldWhere));
        else if (f.key.length > MAX_KEY_LENGTH) {
          out.push(problem('KEY_INVALID', 'error', `A key has at most ${String(MAX_KEY_LENGTH)} characters`, fieldWhere));
        } else if (hasControlCharacter(f.key)) {
          out.push(problem('KEY_INVALID', 'error', `The key ${JSON.stringify(f.key)} contains a control character`, fieldWhere));
        }
        if (seen.has(f.key)) out.push(problem('KEY_DUPLICATE', 'error', `The key "${f.key}" is used more than once`, fieldWhere));
        seen.add(f.key);
      });
      break;
    }
    default:
      break;
  }
  return out;
}

/** Definitions reached from the root, through refs and raw `$ref`s. */
export function usedDefinitions(definition: Definition): Set<string> {
  const used = new Set<string>();
  const visit = (located: Located): void => {
    for (const name of namesUsedBy(located.node)) {
      const target = definition.definitions[name];
      if (used.has(name) || target === undefined) continue;
      used.add(name);
      visit({ node: target, path: undefined, at: definitionPointer(name) });
    }
    for (const child of childrenOf(located)) visit(child);
  };
  visit({ node: definition.root, path: '', at: '/root' });
  return used;
}

/**
 * The rules Zod cannot express (contract §7.1): keys, names, ranges, enums, unions, reference kinds, pickFrom, unknown
 * definitions, the version string, the size limits, and the `DEFINITION_UNUSED` warning. Pre-order; patterns, depth,
 * defaults and compilation are checked elsewhere (`checkDefinition`).
 */
export function checkStructure(definition: Definition): Problem[] {
  const out: Problem[] = [];
  if (!SEMVER_PATTERN.test(definition.schemaVersion)) {
    out.push(
      problem(
        'SCHEMA_VERSION_INVALID',
        'error',
        `The schema version "${definition.schemaVersion}" is not a semantic version (MAJOR.MINOR.PATCH, optional pre-release)`,
      ),
    );
  }
  const nodes = allNodes(definition);
  const names = Object.keys(definition.definitions);
  if (nodes.length > MAX_NODES) {
    out.push(problem('TOO_LARGE', 'error', `A definition has at most ${String(MAX_NODES)} nodes (this one has ${String(nodes.length)})`));
  }
  if (names.length > MAX_DEFINITIONS) {
    out.push(
      problem('TOO_LARGE', 'error', `A definition has at most ${String(MAX_DEFINITIONS)} named definitions (this one has ${String(names.length)})`),
    );
  }
  for (const name of names) {
    if (!DEFINITION_NAME_PATTERN.test(name)) {
      out.push(
        problem(
          'DEFINITION_NAME_INVALID',
          'error',
          `The definition name "${name}" must start with a letter and hold only letters, digits and "_" (at most 64; the "cms-" prefix is reserved)`,
          { at: definitionPointer(name) },
        ),
      );
    }
  }
  for (const located of nodes) out.push(...nodeProblems(definition, located));
  const used = usedDefinitions(definition);
  for (const name of names) {
    if (!used.has(name)) {
      out.push(problem('DEFINITION_UNUSED', 'warning', `No field uses the definition "${name}"`, { at: definitionPointer(name) }));
    }
  }
  return out;
}
