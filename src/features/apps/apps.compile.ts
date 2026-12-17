// Compiles a definition (contract §2) to the authoring and the public JSON Schema 2020-12 (contract §5), with a fixed
// key order so compiled schemas compare byte for byte; `checkDefinition` runs every check of a definition (§7.1).
import type { ValidateFunction } from 'ajv';
import {
  allNodes,
  checkStructure,
  errorsFirst,
  forEachRawObject,
  problem,
  REFERENCE_KINDS,
  type Definition,
  type DefinitionNode,
  type Problem,
  type ReferenceKind,
} from './apps.definition';
import { analyseDepth } from './apps.guardrails';
import { CMS_REF_KEYWORD, CMS_SOURCE_KEYWORD, compileSchema, SCHEMA_VERSION_KEYWORD } from './apps.json-schema';
import { checkPattern } from './apps.pattern';
import { suggestVersion, understatesChange, type VersionSuggestion } from './apps.versioning';

export const JSON_SCHEMA_2020 = 'https://json-schema.org/draft/2020-12/schema';
/** The id pattern of every reference kind (contract §5.1, §5.3). */
export const UUID_PATTERN = '^[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{12}$';

export type CmsPublicDefName = 'cms-grapheme' | 'cms-word' | 'cms-sound' | 'cms-grapheme-sound' | 'cms-syllable' | 'cms-sentence';

/**
 * The reserved public definitions, exactly as contract §5.3 pins them (ftm-cms's `CMS_DEFS` emits the same JSON; both
 * projects test it byte for byte), and `cms-syllable` and `cms-sentence` (Git Issue #114, its contract §2.1–§2.2).
 * Never change one key here without a new contract version.
 */
export const CMS_PUBLIC_DEFS: Readonly<Record<CmsPublicDefName, Record<string, unknown>>> = {
  'cms-grapheme': {
    title: 'Grapheme',
    description: 'A grapheme picked in the CMS, resolved when the content was saved: its text, image and sounds. Open: the CMS may add keys; readers ignore unknown keys.',
    type: 'object',
    required: ['type', 'id', 'text', 'imageUrl', 'sounds'],
    properties: {
      type: {
        title: 'Kind',
        enum: ['grapheme'],
      },
      id: {
        title: 'Grapheme id',
        type: 'string',
        pattern: '^[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{12}$',
      },
      text: {
        title: 'Text',
        description: 'The letter or letter group, e.g. "a" or "sh".',
        type: 'string',
        minLength: 1,
      },
      imageUrl: {
        title: 'Image URL',
        description: 'Absolute URL of the grapheme image, or null when it has none.',
        anyOf: [
          {
            type: 'string',
          },
          {
            type: 'null',
          },
        ],
      },
      sounds: {
        title: 'Sounds',
        description: 'The grapheme\'s sounds, in the grapheme\'s sort order.',
        type: 'array',
        items: {
          '$ref': '#/$defs/cms-grapheme-sound',
        },
      },
    },
  },
  'cms-word': {
    title: 'Word',
    description: 'A word picked in the CMS, resolved when the content was saved: its text, recording and segments. Open: the CMS may add keys; readers ignore unknown keys.',
    type: 'object',
    required: ['type', 'id', 'text', 'audioUrl', 'segments'],
    properties: {
      type: {
        title: 'Kind',
        enum: ['word'],
      },
      id: {
        title: 'Word id',
        type: 'string',
        pattern: '^[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{12}$',
      },
      text: {
        title: 'Text',
        description: 'The word, e.g. "cat".',
        type: 'string',
        minLength: 1,
      },
      audioUrl: {
        title: 'Recording URL',
        description: 'Absolute URL of the recording (a CMS public audio link), or null when there is no recording yet. The game plays nothing for null.',
        anyOf: [
          {
            type: 'string',
          },
          {
            type: 'null',
          },
        ],
      },
      segments: {
        title: 'Segments',
        description: 'The graphemes of the word in word order, each with the grapheme sound it makes in this word.',
        type: 'array',
        items: {
          title: 'Segment',
          type: 'object',
          required: ['grapheme', 'sound'],
          properties: {
            grapheme: {
              title: 'Grapheme',
              description: 'The grapheme of this segment.',
              type: 'object',
              required: ['id', 'text'],
              properties: {
                id: {
                  title: 'Grapheme id',
                  type: 'string',
                  pattern: '^[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{12}$',
                },
                text: {
                  title: 'Grapheme text',
                  type: 'string',
                  minLength: 1,
                },
              },
            },
            sound: {
              '$ref': '#/$defs/cms-grapheme-sound',
            },
          },
        },
      },
    },
  },
  'cms-sound': {
    title: 'Sound',
    description: 'One sound of a grapheme (a grapheme-phoneme correspondence) picked in the CMS, with its recording and its grapheme. Open: the CMS may add keys; readers ignore unknown keys.',
    type: 'object',
    required: ['type', 'id', 'phoneme', 'audioUrl', 'grapheme'],
    properties: {
      type: {
        title: 'Kind',
        enum: ['sound'],
      },
      id: {
        title: 'Sound id',
        type: 'string',
        pattern: '^[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{12}$',
      },
      phoneme: {
        title: 'Phoneme',
        description: 'The phoneme of the sound: its display label (for example "/k/") and its IPA symbol, or null.',
        type: 'object',
        required: ['label', 'ipa'],
        properties: {
          label: {
            title: 'Phoneme label',
            type: 'string',
          },
          ipa: {
            title: 'IPA',
            description: 'IPA symbol of the phoneme, or null when not set.',
            anyOf: [
              {
                type: 'string',
              },
              {
                type: 'null',
              },
            ],
          },
        },
      },
      audioUrl: {
        title: 'Recording URL',
        description: 'Absolute URL of the recording (a CMS public audio link), or null when there is no recording yet. The game plays nothing for null.',
        anyOf: [
          {
            type: 'string',
          },
          {
            type: 'null',
          },
        ],
      },
      grapheme: {
        title: 'Grapheme',
        description: 'The grapheme this sound belongs to.',
        type: 'object',
        required: ['id', 'text'],
        properties: {
          id: {
            title: 'Grapheme id',
            type: 'string',
            pattern: '^[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{12}$',
          },
          text: {
            title: 'Grapheme text',
            type: 'string',
            minLength: 1,
          },
        },
      },
    },
  },
  'cms-grapheme-sound': {
    title: 'Grapheme sound',
    description: 'A sound inside a grapheme (sounds) or a word (segments): its phoneme and recording. Open: the CMS may add keys; readers ignore unknown keys.',
    type: 'object',
    required: ['id', 'phoneme', 'audioUrl'],
    properties: {
      id: {
        title: 'Sound id',
        type: 'string',
        pattern: '^[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{12}$',
      },
      phoneme: {
        title: 'Phoneme',
        description: 'The phoneme of the sound: its display label (for example "/k/") and its IPA symbol, or null.',
        type: 'object',
        required: ['label', 'ipa'],
        properties: {
          label: {
            title: 'Phoneme label',
            type: 'string',
          },
          ipa: {
            title: 'IPA',
            description: 'IPA symbol of the phoneme, or null when not set.',
            anyOf: [
              {
                type: 'string',
              },
              {
                type: 'null',
              },
            ],
          },
        },
      },
      audioUrl: {
        title: 'Recording URL',
        description: 'Absolute URL of the recording (a CMS public audio link), or null when there is no recording yet. The game plays nothing for null.',
        anyOf: [
          {
            type: 'string',
          },
          {
            type: 'null',
          },
        ],
      },
    },
  },
  'cms-syllable': {
    title: 'Syllable',
    description: 'A syllable picked in the CMS, resolved when the content was saved: its text and recording. Open: the CMS may add keys; readers ignore unknown keys.',
    type: 'object',
    required: ['type', 'id', 'text', 'audioUrl'],
    properties: {
      type: {
        title: 'Kind',
        enum: ['syllable'],
      },
      id: {
        title: 'Syllable id',
        type: 'string',
        pattern: '^[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{12}$',
      },
      text: {
        title: 'Text',
        description: 'The syllable, e.g. "ka".',
        type: 'string',
        minLength: 1,
      },
      audioUrl: {
        title: 'Recording URL',
        description: 'Absolute URL of the recording (a CMS public audio link), or null when there is no recording yet. The game plays nothing for null.',
        anyOf: [
          {
            type: 'string',
          },
          {
            type: 'null',
          },
        ],
      },
    },
  },
  'cms-sentence': {
    title: 'Sentence',
    description: 'A sentence picked in the CMS, resolved when the content was saved: its text and recording. Open: the CMS may add keys; readers ignore unknown keys.',
    type: 'object',
    required: ['type', 'id', 'text', 'audioUrl'],
    properties: {
      type: {
        title: 'Kind',
        enum: ['sentence'],
      },
      id: {
        title: 'Sentence id',
        type: 'string',
        pattern: '^[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{12}$',
      },
      text: {
        title: 'Text',
        description: 'The sentence, e.g. "The cat sat.".',
        type: 'string',
        minLength: 1,
      },
      audioUrl: {
        title: 'Recording URL',
        description: 'Absolute URL of the recording (a CMS public audio link), or null when there is no recording yet. The game plays nothing for null.',
        anyOf: [
          {
            type: 'string',
          },
          {
            type: 'null',
          },
        ],
      },
    },
  },
};

type JsonObject = Record<string, unknown>;

/** Serialization used for byte comparisons (contract §5.1): two-space JSON, LF, a final newline. */
export const serializeSchema = (schema: unknown): string => `${JSON.stringify(schema, null, 2)}\n`;

/** The kinds of a reference node in canonical order (grapheme, word, sound). */
export const canonicalKinds = (to: readonly string[]): ReferenceKind[] => REFERENCE_KINDS.filter((kind) => to.includes(kind));

type Mode = 'authoring' | 'public';

interface Compiler {
  mode: Mode;
  /** Reference kinds used anywhere (public mode adds their cms-* definitions). */
  kinds: Set<ReferenceKind>;
}

/** `title`, then `description`, each only when set. */
const annotations = (node: { title?: string | undefined; description?: string | undefined }): JsonObject => {
  const out: JsonObject = {};
  if (node.title !== undefined) out['title'] = node.title;
  if (node.description !== undefined) out['description'] = node.description;
  return out;
};

/** Copies the keys that are set, in the order given. */
const pick = (source: Readonly<Record<string, unknown>>, keys: readonly string[]): JsonObject => {
  const out: JsonObject = {};
  for (const key of keys) if (source[key] !== undefined) out[key] = source[key];
  return out;
};

const sourceOf = (pickFrom: readonly string[] | undefined): JsonObject =>
  pickFrom === undefined ? {} : { [CMS_SOURCE_KEYWORD]: pickFrom.length === 1 ? pickFrom[0] : [...pickFrom] };

const requiredOf = (fields: readonly { key: string; required: boolean }[]): JsonObject => {
  const required = fields.filter((f) => f.required).map((f) => f.key);
  return required.length > 0 ? { required } : {};
};

/** The keywords of a node, without its title and description (contract §5.1 table and key order). */
function keywords(node: DefinitionNode, c: Compiler): JsonObject {
  const authoring = c.mode === 'authoring';
  switch (node.type) {
    case 'string':
      return {
        type: 'string',
        ...pick(node, ['minLength', 'maxLength', 'pattern', 'default']),
        ...(authoring ? sourceOf(node.pickFrom) : {}),
      };
    case 'integer':
    case 'number':
      return { type: node.type, ...pick(node, ['minimum', 'maximum', 'default']) };
    case 'boolean':
      return { type: 'boolean', ...pick(node, ['default']) };
    case 'enum':
      return { enum: [...node.values], ...pick(node, ['default']) };
    case 'object':
      return {
        type: 'object',
        ...requiredOf(node.fields),
        additionalProperties: false,
        properties: properties(node.fields, c),
      };
    case 'map':
      return {
        type: 'object',
        ...requiredOf(node.fields),
        ...(node.fields.length > 0 ? { properties: properties(node.fields, c) } : {}),
        additionalProperties: compileNode(node.values, c),
      };
    case 'array':
      return { type: 'array', ...pick(node, ['minItems', 'maxItems']), items: compileNode(node.items, c) };
    case 'union':
      return {
        anyOf: node.options.map((option) =>
          pick(option, option.type === 'string' ? ['type', 'minLength', 'maxLength', 'pattern'] : ['type', 'minimum', 'maximum']),
        ),
        ...pick(node, ['default']),
      };
    case 'ref':
      return { $ref: `#/$defs/${node.definition}`, ...(authoring ? sourceOf(node.pickFrom) : {}) };
    case 'reference': {
      const kinds = canonicalKinds(node.to);
      for (const kind of kinds) c.kinds.add(kind);
      if (!authoring) {
        const refs = kinds.map((kind) => ({ $ref: `#/$defs/cms-${kind}` }));
        return refs.length === 1 ? { ...refs[0] } : { anyOf: refs };
      }
      return {
        type: 'object',
        [CMS_REF_KEYWORD]: kinds,
        required: ['type', 'id'],
        additionalProperties: false,
        properties: { type: { enum: [...kinds] }, id: { type: 'string', pattern: UUID_PATTERN } },
      };
    }
    case 'raw':
      return structuredClone(node.schema);
  }
}

function properties(fields: readonly { key: string; node: DefinitionNode }[], c: Compiler): JsonObject {
  const out: JsonObject = {};
  for (const f of fields) out[f.key] = compileNode(f.node, c);
  return out;
}

function compileNode(node: DefinitionNode, c: Compiler): JsonObject {
  // A raw fragment is verbatim: no title or description of its own.
  if (node.type === 'raw') return keywords(node, c);
  return { ...annotations(node), ...keywords(node, c) };
}

/** The order the reserved definitions are appended in (contract §5.2). */
const CMS_DEF_ORDER: readonly CmsPublicDefName[] = ['cms-grapheme', 'cms-word', 'cms-sound', 'cms-grapheme-sound', 'cms-syllable', 'cms-sentence'];

/** The reserved definitions a public schema needs for the kinds it uses. */
export function cmsDefsFor(kinds: ReadonlySet<ReferenceKind>): CmsPublicDefName[] {
  const needed = new Set<CmsPublicDefName>();
  for (const kind of kinds) needed.add(`cms-${kind}`);
  if (kinds.has('grapheme') || kinds.has('word')) needed.add('cms-grapheme-sound');
  return CMS_DEF_ORDER.filter((name) => needed.has(name));
}

function compileDocument(definition: Definition, mode: Mode): JsonObject {
  const c: Compiler = { mode, kinds: new Set() };
  const { root } = definition;
  const document: JsonObject = {
    $schema: JSON_SCHEMA_2020,
    ...annotations(root),
    [SCHEMA_VERSION_KEYWORD]: definition.schemaVersion,
    ...keywords(root, c),
  };
  const defs: JsonObject = {};
  for (const [name, node] of Object.entries(definition.definitions)) defs[name] = compileNode(node, c);
  if (mode === 'public') for (const name of cmsDefsFor(c.kinds)) defs[name] = structuredClone(CMS_PUBLIC_DEFS[name]);
  if (Object.keys(defs).length > 0) document['$defs'] = defs;
  return document;
}

export interface CompiledSchemas {
  /** The authoring schema (contract §5.1). */
  compiled: JsonObject;
  /** The public schema (contract §5.2). */
  publicSchema: JsonObject;
}

/** Compiles a definition; deterministic. Assumes the definition passed its structural checks. */
export function compileDefinition(definition: Definition): CompiledSchemas {
  return { compiled: compileDocument(definition, 'authoring'), publicSchema: compileDocument(definition, 'public') };
}

// Checks -------------------------------------------------------------------------------------------------------------

const messageOf = (error: unknown): string => (error instanceof Error ? error.message : String(error));

/** PATTERN_INVALID / PATTERN_UNSAFE for string nodes, union options, and patterns inside raw fragments. */
export function patternProblems(definition: Definition): Problem[] {
  const out: Problem[] = [];
  const check = (pattern: string, path: string | undefined, at: string, what = 'The pattern'): void => {
    const result = checkPattern(pattern);
    if (!result.ok) out.push(problem(result.code, 'error', `${what} ${JSON.stringify(pattern)} is refused: ${result.reason}`, { path, at }));
  };
  for (const { node, path, at } of allNodes(definition)) {
    if (node.type === 'string' && node.pattern !== undefined) check(node.pattern, path, at);
    if (node.type === 'union') {
      node.options.forEach((option, i) => {
        if (option.type === 'string' && option.pattern !== undefined) check(option.pattern, path, `${at}/options/${String(i)}`);
      });
    }
    if (node.type === 'raw') {
      forEachRawObject(node.schema, `${at}/schema`, (value, valueAt) => {
        if (typeof value['pattern'] === 'string') check(value['pattern'], path, valueAt);
        const patternProperties = value['patternProperties'];
        if (typeof patternProperties === 'object' && patternProperties !== null && !Array.isArray(patternProperties)) {
          for (const key of Object.keys(patternProperties)) check(key, path, `${valueAt}/patternProperties`, 'The patternProperties key');
        }
      });
    }
  }
  return out;
}

const containsKey = (value: unknown, key: string): boolean => {
  let found = false;
  forEachRawObject(value, '', (object) => {
    if (key in object) found = true;
  });
  return found;
};

/** DEFAULT_INVALID: a default must satisfy its own node (compiled alone, without the default). */
function defaultProblems(definition: Definition, compile: (schema: JsonObject) => ValidateFunction): Problem[] {
  const out: Problem[] = [];
  for (const { node, path, at } of allNodes(definition)) {
    if (!('default' in node) || node.default === undefined) continue;
    const { default: value, ...rest } = node;
    const schema = { $schema: JSON_SCHEMA_2020, ...keywords(rest, { mode: 'public', kinds: new Set() }) };
    let valid: boolean;
    try {
      valid = compile(schema)(value);
    } catch {
      // A node that does not compile alone is reported by COMPILE_FAILED.
      continue;
    }
    if (!valid) {
      out.push(problem('DEFAULT_INVALID', 'error', `The default ${JSON.stringify(value)} does not satisfy its own field`, { path, at }));
    }
  }
  return out;
}

/** RAW_INVALID: a raw fragment holding `x-cms-ref`, or one that does not compile (inside the document, so its $refs resolve). */
function rawProblems(definition: Definition, defs: unknown, compile: (schema: JsonObject) => ValidateFunction): Problem[] {
  const out: Problem[] = [];
  for (const { node, path, at } of allNodes(definition)) {
    if (node.type !== 'raw') continue;
    if (containsKey(node.schema, CMS_REF_KEYWORD)) {
      out.push(problem('RAW_INVALID', 'error', `An as-is fragment cannot hold "${CMS_REF_KEYWORD}" (references are modelled nodes)`, { path, at }));
      continue;
    }
    try {
      compile({ $schema: JSON_SCHEMA_2020, ...(defs === undefined ? {} : { $defs: defs }), type: 'object', properties: { fragment: node.schema } });
    } catch (error: unknown) {
      out.push(problem('RAW_INVALID', 'error', `The as-is fragment does not compile: ${messageOf(error)}`, { path, at }));
    }
  }
  return out;
}

/** What a check answers (contract §8.1 `CheckResult`). */
export interface DefinitionCheck {
  ok: boolean;
  errors: Problem[];
  warnings: Problem[];
  compiled: JsonObject | null;
  publicSchema: JsonObject | null;
  /** Against the app's latest version (contract §3.4); computed even when `ok` is false. */
  versionSuggestion: VersionSuggestion;
}

/**
 * Every check of a definition: structure, patterns, depth, then (when those leave nothing that stops compiling)
 * defaults, raw fragments and the compile of both schemas (`COMPILE_FAILED` as a safety net); and the version
 * suggestion against `latest`, the app's latest version (null when it has none), with the
 * `SCHEMA_VERSION_UNDERSTATES_CHANGE` warning. Errors come before warnings; the schemas are null unless `ok`.
 */
export function checkDefinition(
  definition: Definition,
  latest: Definition | null = null,
  compile: (schema: JsonObject) => ValidateFunction = compileSchema,
): DefinitionCheck {
  const found = [...checkStructure(definition), ...patternProblems(definition), ...analyseDepth(definition)];
  const blocking = found.some((p) => p.severity === 'error' && p.code !== 'DEPTH_EXCEEDED' && p.code !== 'DEFINITION_CYCLE' && p.code !== 'TOO_LARGE');
  let schemas: CompiledSchemas | undefined;
  if (!blocking) {
    schemas = compileDefinition(definition);
    found.push(...defaultProblems(definition, compile), ...rawProblems(definition, schemas.compiled['$defs'], compile));
    if (!found.some((p) => p.severity === 'error')) {
      for (const [which, schema] of [
        ['authoring', schemas.compiled],
        ['public', schemas.publicSchema],
      ] as const) {
        try {
          compile(schema);
        } catch (error: unknown) {
          found.push(problem('COMPILE_FAILED', 'error', `The compiled ${which} schema does not compile: ${messageOf(error)}`));
        }
      }
    }
  }
  const versionSuggestion = suggestVersion(latest, definition);
  const understated = understatesChange(versionSuggestion, definition.schemaVersion);
  if (understated) found.push(understated);
  const { errors, warnings } = errorsFirst(found);
  const ok = errors.length === 0 && schemas !== undefined;
  return {
    ok,
    errors,
    warnings,
    compiled: ok ? (schemas?.compiled ?? null) : null,
    publicSchema: ok ? (schemas?.publicSchema ?? null) : null,
    versionSuggestion,
  };
}
