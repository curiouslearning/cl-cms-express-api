# Schema builder and resolved references — cross-project contract

Status: draft v4 of the app-management contract (2026-10-22; revised the same day with the user's answers to Q1–Q6:
sound references, the version suggestion and breaking changes §3.4, `SCHEMA_VERSION_NOT_GREATER`; revised again after
ftm-cms built 3.0.0: the public `cms-*` definitions are pinned byte for byte in §5.3, the key order of compiled
schemas is fixed in §5.1, and the public endpoint never serves unresolved references §6.6). Extends v3
(`specs/011-public-phonics-audio/contracts/app-management-contract.md`); where they differ, this document wins.
Owner: orchestrator. Projects: `cl-cms-express-api/` (implements), `cl-cms-app/` (builder UI and content form),
`ftm-cms/` (reads resolved documents, content-schema 3.0.0). Spec: `specs/017-schema-builder/spec.md`.

Conventions as before: every path is under the API origin; errors use the envelope
`{ "error": { "code", "message", "details?" } }`; dates are ISO 8601 strings; ids are UUIDs (400 when malformed).
Roles: **admin** = `ADMIN_ROLES`; **editor** = `EDITOR_ROLES` (editors and admins); **signed-in** = anyone signed in.

---

## 1. Summary of the change

- The CMS owns each app's schema as a **definition** (§2), saved as immutable numbered **versions**. The definition
  compiles to JSON Schema 2020-12: an **authoring schema** (the content form and its validation) and a **public
  schema** (the documents the app/game receives) (§5).
- The CMS no longer fetches `<appUrl>/content-schema.json` by itself. A JSON Schema can be **imported** (upload, or a
  one-time fetch from the app URL on an admin's request) (§4). Old endpoints are deprecated, still working (§8.4).
- Reference fields store `{ "type", "id" }` in the authoring document (`type` = `grapheme`, `word` or `sound`). On save
  the API checks them and stores a **resolved document** where each reference is the full public grapheme, word or
  sound object (§6).
- The admin sets the schema version; the CMS **suggests** it (major / minor / patch from the changes since the current
  version) and lists the breaking changes (§3.4). Versions only go up. The public content endpoint
  serves the resolved document.
- Guardrails: depth warnings, a stronger warning for nested lists of objects, depth > 8 refused (§3).
- Contents show **schema outdated** and **references outdated**; editors can **re-resolve** one content at a time (§9).
  Referenced graphemes, sounds and words cannot be deleted (409) and have "where used" lists (§8.5).

## 2. Definition format (`cms-definition/1`)

### 2.1 Document

```json
{
  "format": "cms-definition/1",
  "schemaVersion": "3.0.0",
  "root": { "type": "object", "title": "…", "description": "…", "fields": [ … ] },
  "definitions": { "stone": { "type": "object", "fields": [ … ] } }
}
```

| Key | Type | Rules |
|---|---|---|
| `format` | `"cms-definition/1"` | required, exact |
| `schemaVersion` | string | required; semantic version `MAJOR.MINOR.PATCH[-pre]` (`^(0\|[1-9]\d*)\.(0\|[1-9]\d*)\.(0\|[1-9]\d*)(-[0-9A-Za-z.-]+)?$`); compiles to top-level `x-schema-version`; set by the admin, suggested by the CMS (§3.4); unique per app and greater than the current version (§8.1) |
| `root` | object node or map node | required; its `title`/`description` are the document's |
| `definitions` | object, name → node | optional (default `{}`); names match `^[A-Za-z][A-Za-z0-9_]{0,63}$`; at most 200; order kept |

### 2.2 Common node keys

Every node has `type` (the discriminator below). Every node except `raw` may have `title` (string, 1–200) and
`description` (string, 1–2000). Unknown keys are refused (400). A definition has at most 5,000 nodes (fields count
their node; `raw` counts as one).

### 2.3 Field (inside `object.fields` and `map.fields`)

```json
{ "key": "Select your player", "required": false, "node": { "type": "ref", "definition": "audioUrl" } }
```

- `key`: the wire name, exactly as it appears in documents: 1–200 characters, any letters, spaces, punctuation and
  casing; no control characters (U+0000–U+001F, U+007F); unique within its object/map.
- `required`: boolean, default `false`.
- Field order is the form's order and the `properties` order of the compiled schema.

### 2.4 Primitive nodes

| `type` | Extra keys | Rules |
|---|---|---|
| `string` | `minLength?`, `maxLength?` (integers ≥ 0), `pattern?` (§3.3), `default?` (string), `pickFrom?` | `minLength ≤ maxLength`; `default` must satisfy the node |
| `integer` | `minimum?`, `maximum?` (integers), `default?` (integer) | `minimum ≤ maximum` |
| `number` | `minimum?`, `maximum?` (numbers), `default?` (number) | `minimum ≤ maximum` |
| `boolean` | `default?` (boolean) | |
| `enum` | `values` (1–500 distinct strings, numbers or booleans), `default?` | `default` is one of `values` |

`pickFrom` (string nodes, and `ref` nodes whose target is a string): a non-empty list of distinct `"grapheme"`,
`"word"`, `"audio"`. It is a **picker hint on a free-text string** (the v3 `x-cms-source` meaning: suggestions, any
text allowed). Use `reference` (§2.8) for strict references.

### 2.5 `object` (closed)

`{ "type": "object", "fields": [Field…] }`. No other keys are allowed in documents (`additionalProperties: false`).
`fields` may be empty.

### 2.6 `map` (dynamic keys)

`{ "type": "map", "values": Node, "fields"?: [Field…] }`. Any key is allowed; keys listed in `fields` use their own
node (and may be required), every other key uses `values`. Example: FTM `OtherAudios`.

### 2.7 `array`

`{ "type": "array", "items": Node, "minItems"?: int ≥ 0, "maxItems"?: int ≥ 0 }`; `minItems ≤ maxItems`.

### 2.8 `reference` (strict)

`{ "type": "reference", "to": [Kind…] }`, `to` = 1–3 distinct kinds among `"grapheme"`, `"word"`, `"sound"`, in any
combination (`["sound"]`, `["sound", "word"]`, …). A **sound** is one grapheme sound (a grapheme–phoneme
correspondence with its recording).

- The authoring document stores **`{ "type": "grapheme" | "word" | "sound", "id": "<uuid>" }`**: exactly these two
  keys, `type` one of `to`, `id` the grapheme, word or sound id. Free text is invalid.
- On save the target must exist and belong to the content's language; a sound's language is its grapheme's (§6.5).
- The resolved document holds the public object (§6.1, §6.2, §6.3) instead.
- A reference is a field value only: not a map key, enum value or union option. It is a leaf for depth (§3.1).

### 2.9 `union` (primitive)

`{ "type": "union", "options": [Option…], "default"?: string | number | boolean }` with 2–4 options, distinct `type`s,
each one of:
`{ "type": "string", minLength?, maxLength?, pattern? }`, `{ "type": "integer", minimum?, maximum? }`,
`{ "type": "number", minimum?, maximum? }`, `{ "type": "boolean" }`. A value is valid when it matches **any** option.
`default` must match one option.

### 2.10 `ref` (named definition)

`{ "type": "ref", "definition": "<name>", "pickFrom"?: […] }`. Uses `definitions[<name>]` at this place. `title` and
`description` on the `ref` override the definition's own for this use. No `default`.

### 2.11 `raw` (as-is fragment; created by import)

`{ "type": "raw", "schema": { …JSON Schema 2020-12 subschema… } }`. Compiled verbatim into both schemas. The builder
shows it read-only (it may be deleted or replaced with a modelled node). Its `$ref`s may point at
`#/$defs/<definition name>`. Its patterns are checked (§3.3); its structure counts for depth (§3.1). It cannot contain
references.

### 2.12 Example (from the FTM 2.1.0 import; full file in the API repo: `src/features/apps/fixtures/ftm-definition.json`)

```json
{
  "format": "cms-definition/1",
  "schemaVersion": "2.1.0",
  "root": {
    "type": "object",
    "title": "Feed The Monster content document",
    "description": "The level content for one language of Feed The Monster: …",
    "fields": [
      { "key": "title", "required": true, "node": { "type": "string", "title": "Game title", "description": "…", "minLength": 1 } },
      { "key": "RightToLeft", "required": true, "node": { "type": "boolean", "title": "Right-to-left script", "description": "…", "default": false } },
      { "key": "OtherAudios", "required": true, "node": {
          "type": "map", "title": "Other voice-over recordings", "description": "…",
          "fields": [ { "key": "Select your player", "required": false, "node": { "type": "ref", "definition": "audioUrl", "title": "\"Select your player\" recording", "description": "…" } } ],
          "values": { "type": "ref", "definition": "audioUrl" } } },
      { "key": "version", "required": false, "node": { "type": "union", "title": "Legacy version", "description": "…", "options": [ { "type": "string" }, { "type": "number" } ] } },
      { "key": "Levels", "required": true, "node": { "type": "array", "title": "Levels", "description": "…", "minItems": 1, "items": { "type": "ref", "definition": "level" } } }
    ]
  },
  "definitions": {
    "audioUrl": { "type": "string", "title": "Audio URL", "description": "…", "pattern": "^\\s*https?://\\S+$" },
    "prompt": { "type": "object", "title": "Prompt", "description": "…", "fields": [
      { "key": "PromptText", "required": true, "node": { "type": "string", "title": "Prompt text", "description": "…", "minLength": 1, "pickFrom": ["grapheme", "word"] } },
      { "key": "PromptAudio", "required": true, "node": { "type": "ref", "definition": "audioUrl", "title": "Prompt recording", "description": "…", "pickFrom": ["audio"] } } ] },
    "stone": { "type": "object", "title": "Stone", "description": "…", "fields": [
      { "key": "StoneText", "required": true, "node": { "type": "string", "title": "Stone text", "description": "…", "minLength": 1, "pickFrom": ["grapheme"] } } ] }
  }
}
```

A 3.0.0 definition (designed by ftm-dev, §11) would turn `StoneText` into `{ "type": "reference", "to": ["grapheme"] }`,
`PromptText` into `{ "type": "reference", "to": ["grapheme", "word"] }` and `PromptAudio` into
`{ "type": "reference", "to": ["sound"] }` (or `["sound", "word"]` if Word levels keep the whole word's recording).

## 3. Guardrails

### 3.1 Depth

- The root is depth 1. Entering an `object`, `map` or `array` node adds 1 (that node is at the new depth). A `ref` adds
  nothing; the definition it uses is measured **at this place** (so one definition can produce problems at several
  paths). `reference`, `union` and primitives are leaves. Inside `raw`, a subschema is a container when it has `type`
  `"object"`/`"array"`, `properties`, `items`, `prefixItems`, `patternProperties` or a schema `additionalProperties`;
  `anyOf`/`oneOf`/`allOf` and `$ref` are followed without adding a level.
- Depth ≥ 4: warning `NESTING_DEEP` (severity `warning`) for **each** container at depth ≥ 4.
- An array whose items are an object or map (through `ref`s), inside another such array (any ancestor): warning
  `NESTED_OBJECT_LISTS` (severity `strong-warning`) for the inner array.
- Depth ≥ 9 (> 8): error `DEPTH_EXCEEDED` for each such container. A save is refused (422).
- A definition reached again while expanding itself (directly or through others): error `DEFINITION_CYCLE`.

### 3.2 Problem locations, and the FTM 2.1.0 result

Each problem (§7) has `path`, the **instance path template** where it occurs (JSON Pointer of keys, `~0`/`~1`
escaped; `[]` stands for "any array item", `{}` for "any other map key"; the root is `""`), and `at`, the JSON Pointer
into the definition document of the node concerned (after following `ref`s; the root is `/root`). Problems are listed
in pre-order (fields in order, definitions expanded where used), errors before warnings.

Importing `ftm-content-schema.json` (2.1.0) gives exactly these warnings and no error (deepest depth 7):

| code | path | at | depth |
|---|---|---|---|
| `NESTING_DEEP` | `/Levels/[]/LevelMeta` | `/definitions/levelMeta` | 4 |
| `NESTING_DEEP` | `/Levels/[]/Puzzles` | `/definitions/level/fields/1/node` | 4 |
| `NESTED_OBJECT_LISTS` | `/Levels/[]/Puzzles` | `/definitions/level/fields/1/node` | 4 |
| `NESTING_DEEP` | `/Levels/[]/Puzzles/[]` | `/definitions/puzzle` | 5 |
| `NESTING_DEEP` | `/Levels/[]/Puzzles/[]/prompt` | `/definitions/prompt` | 6 |
| `NESTING_DEEP` | `/Levels/[]/Puzzles/[]/targetstones` | `/definitions/puzzle/fields/2/node` | 6 |
| `NESTED_OBJECT_LISTS` | `/Levels/[]/Puzzles/[]/targetstones` | `/definitions/puzzle/fields/2/node` | 6 |
| `NESTING_DEEP` | `/Levels/[]/Puzzles/[]/targetstones/[]` | `/definitions/stone` | 7 |
| `NESTING_DEEP` | `/Levels/[]/Puzzles/[]/foilstones` | `/definitions/puzzle/fields/3/node` | 6 |
| `NESTED_OBJECT_LISTS` | `/Levels/[]/Puzzles/[]/foilstones` | `/definitions/puzzle/fields/3/node` | 6 |
| `NESTING_DEEP` | `/Levels/[]/Puzzles/[]/foilstones/[]` | `/definitions/stone` | 7 |

(Pre-order: a node's own warnings, `NESTING_DEEP` first, then its children's. The API scenario fixes this order.)

### 3.3 Patterns (ReDoS)

A `pattern` (in `string` nodes, union options and `raw` fragments, and every `patternProperties` key in `raw`) must:

1. be at most 512 characters, and compile as a JavaScript regular expression with the `u` flag (as Ajv 2020 does):
   else `PATTERN_INVALID`;
2. not apply a quantifier with an upper bound above 1 (`*`, `+`, `{n,}`, `{n,m}` with m > 1) to a group that contains
   such a quantifier (`(a+)+`, `(\w*)*`) or an alternation (`(a|ab)*`), and not use backreferences (`\1`, `\k<x>`):
   else `PATTERN_UNSAFE`.

Known residual risk (admin-only, accepted): polynomial backtracking from adjacent quantifiers (`\s*\s*$`) is not
detected.

### 3.4 Version suggestion and breaking changes

The admin sets `schemaVersion`; the CMS **suggests** it. Check, import and save responses carry a `VersionSuggestion`
computed by comparing the definition with the app's **current** version (the **old** definition). A saved version
stores the suggestion it was saved with.

```ts
interface VersionSuggestion {
  current: string | null;            // the current version's schemaVersion; null when the app has none
  bump: 'initial' | 'none' | 'patch' | 'minor' | 'major';
  suggested: string;                 // see "Suggested version"
  breakingChanges: Change[];         // bump is major exactly when this is not empty
  additiveChanges: Change[];
}
interface Change {
  code: string;                      // tables below
  path: string;                      // instance path template, as §3.2 ("" = the root)
  at?: string;                       // JSON Pointer into the NEW definition (absent for removals)
  message: string;                   // human-readable, names the old and new value where useful
}
```

**How the definitions are compared.** Both definitions are expanded (every `ref` replaced by its definition at the
place of use, as for depth), so renaming or reorganising named definitions is not a change by itself. Nodes are paired
by instance path: object/map fields by `key`, array items by `[]`, map values by `{}`. Keys are compared exactly, so a
**renamed field is a removed field plus an added field**. Changes are listed in pre-order of the new definition, then
removals in pre-order of the old one.

**Breaking** (existing content valid under the old version may be invalid under the new one) → `major`:

| Code | Change |
|---|---|
| `FIELD_REMOVED` | a field (object field or map named field) of the old definition is gone (includes a rename). For an object this refuses documents that still have the key; for a map, the key's value now falls under `values` |
| `FIELD_NOW_REQUIRED` | an optional field becomes required |
| `REQUIRED_FIELD_ADDED` | a new field is required |
| `TYPE_CHANGED` | the node type changes, except the widenings listed as additive (e.g. `string` → `integer`, `number` → `integer`, `union` → a primitive, `array` → `object`, `enum` → `string` unless every old value is a string and the new string has no constraint, any node → or from `reference`) |
| `MAP_CLOSED` | `map` → `object` (other keys are no longer allowed) |
| `CONSTRAINT_TIGHTENED` | `minLength`, `minimum`, `minItems` added or raised; `maxLength`, `maximum`, `maxItems` added or lowered (also inside union options) |
| `PATTERN_CHANGED` | a `pattern` added or changed (regular expressions are not compared for inclusion) |
| `ENUM_VALUE_REMOVED` | an enum value is gone |
| `UNION_OPTION_REMOVED` | a union option type is gone |
| `REFERENCE_KIND_REMOVED` | a kind is gone from a reference's `to` |
| `RAW_CHANGED` | a `raw` fragment differs (canonical JSON), or a node becomes or stops being `raw` (fragments are not analysed) |

**Additive** (everything valid before stays valid; new things become possible) → `minor` when there is no breaking
change:

| Code | Change |
|---|---|
| `OPTIONAL_FIELD_ADDED` | a new field that is not required |
| `FIELD_NOW_OPTIONAL` | a required field becomes optional |
| `TYPE_WIDENED` | `integer` → `number`; a primitive → a `union` with an option of that type whose constraints are not tighter; `enum` of strings → unconstrained `string`; `object` → `map` with the same fields |
| `CONSTRAINT_LOOSENED` | a min removed or lowered, a max removed or raised, a pattern removed |
| `ENUM_VALUE_ADDED` | a new enum value |
| `UNION_OPTION_ADDED` | a new union option type |
| `REFERENCE_KIND_ADDED` | a new kind in `to` |

**Annotation-only** → `patch`: anything else that makes the definitions differ (canonical JSON, ignoring
`schemaVersion`) without a breaking or additive change: `title`, `description`, `default`, `pickFrom`, field order,
named definitions renamed, added or removed without changing any expanded node. Annotation changes are not listed.

**Bump and suggested version**:

| `bump` | When | `suggested` (from `current` = `X.Y.Z[-pre]`) |
|---|---|---|
| `initial` | the app has no current version (new app, `needs-import`) | `1.0.0` |
| `none` | the definitions are equal (ignoring `schemaVersion`) | `current` |
| `patch` | annotation-only | `X.Y.(Z+1)` |
| `minor` | additive changes, no breaking change | `X.(Y+1).0` |
| `major` | at least one breaking change | `(X+1).0.0` |

A pre-release suffix of `current` is dropped. Breaking means "for content valid under the old version"; it does not
look at the stored contents (a breaking change that no content hits still suggests `major`).

**Rules on save** (in this order; A2, A11):

1. Same definition and same `schemaVersion` as the current version → 200, nothing saved.
2. `schemaVersion` equal to any earlier version's of the app → 409 `SCHEMA_VERSION_TAKEN`.
3. An app with a current version: `schemaVersion` not greater than the current one by semantic-version precedence → 409
   `SCHEMA_VERSION_NOT_GREATER` with `{ currentSchemaVersion, suggested }`. **Refused rather than allowed**
   (assumption A11): games and caches compare versions to detect new content shapes.
4. Greater than current, but the chosen version's own bump (`major` if `X` grew, `minor` if only `Y` grew, else
   `patch`) is smaller than `bump` (for example `3.1.0` after `3.0.0` with a breaking change) → saved, with the warning
   `SCHEMA_VERSION_UNDERSTATES_CHANGE` in the version's `warnings`; the check endpoint reports the same warning for the
   definition's `schemaVersion` (assumption A11: the suggestion is a heuristic and the
   admin may know no content is affected).
5. An app without a current version accepts any valid `schemaVersion` (an import keeps its own, e.g. `2.1.0`).

## 4. Import (JSON Schema 2020-12 → definition)

Input: a JSON object. Refused (422 `IMPORT_FAILED`, message names the reason) when: not an object; `$schema` present
and not `https://json-schema.org/draft/2020-12/schema`; it does not compile with Ajv 2020 strict (with the
`x-schema-version`, `x-cms-source` and `x-cms-ref` keywords registered); its root does not map to an object or map.

Mapping (applied recursively; "S" is the subschema):

| JSON Schema | Definition |
|---|---|
| top-level `x-schema-version` | `schemaVersion` (missing → `""`, reported as `SCHEMA_VERSION_INVALID` until fixed) |
| top-level `$schema` | dropped (the compiler writes it) |
| top-level `$id` | dropped, warning `IMPORT_DROPPED_ANNOTATION` |
| `$defs` (top level) | `definitions` (same names; a name the format does not allow → that definition is refused: `DEFINITION_NAME_INVALID`) |
| S with `title`, `description` | the node's `title`, `description` |
| `type: "string"` + `minLength`/`maxLength`/`pattern`/`default` | `string` |
| `x-cms-source` (string or array) on a string or `$ref` | `pickFrom` (known values kept, unknown dropped with `IMPORT_DROPPED_ANNOTATION`) |
| `type: "integer"` / `"number"` + `minimum`/`maximum`/`default` | `integer` / `number` |
| `type: "boolean"` + `default` | `boolean` |
| `enum` (with or without a matching `type`) + `default` | `enum` |
| `const` | `enum` with one value |
| `type: "object"`, `properties`, `required` ⊆ properties, `additionalProperties: false` | `object` |
| `type: "object"`, `additionalProperties`: a schema, optional `properties`/`required` | `map` (`values` = converted `additionalProperties`) |
| `type: "array"`, `items`, `minItems`, `maxItems` | `array` |
| `anyOf` of 2–4 primitive options (each only `type` + its constraints, distinct types) + optional `title`/`description`/`default` | `union` |
| `$ref: "#/$defs/<name>"` + optional `title`/`description`/`x-cms-source` | `ref` |
| `x-cms-ref` object (an authoring schema exported from the CMS) | `reference` |
| pure annotations: `examples`, `$comment`, `deprecated`, `readOnly`, `writeOnly` | dropped, warning `IMPORT_DROPPED_ANNOTATION` |
| anything else that affects validation (`oneOf`, `allOf`, `not`, `if`/`then`/`else`, `patternProperties`, `propertyNames`, `minProperties`, `maxProperties`, `dependentRequired`, `uniqueItems`, `contains`, `prefixItems`, `exclusiveMinimum`, `exclusiveMaximum`, `multipleOf`, `format`, `type` arrays, `null`, an object without `additionalProperties` (open), `required` naming an undeclared key, `$ref` with other siblings, non-local `$ref`, `default` on objects/arrays, …) | the smallest enclosing node becomes `raw` with S verbatim; warning `IMPORTED_AS_RAW` naming the keywords |

The import response carries the definition, its errors and warnings (§7) and its compiled schemas. **Import never
saves**; the admin saves the definition through §8.1 (optionally recording `importedFrom`).

Guarantee (tested on FTM 2.1.0): `compile(import(S))` accepts exactly the documents `S` accepts.

## 5. Compiled schemas

Both are JSON Schema 2020-12, deterministic for a definition, stored with the version (never recompiled).

### 5.1 Authoring schema (`compiled`; also `app.schema`)

Top level: `$schema` (2020-12), the root's `title`/`description`, `x-schema-version`, the root's keywords, `$defs`
(the definitions, when any).

| Node | Compiles to |
|---|---|
| `string` | `{ "type": "string", minLength?, maxLength?, pattern?, default?, "x-cms-source"? }` |
| `integer` / `number` | `{ "type": "integer"\|"number", minimum?, maximum?, default? }` |
| `boolean` | `{ "type": "boolean", default? }` |
| `enum` | `{ "enum": [...], default? }` |
| `object` | `{ "type": "object", "required"?: [...], "additionalProperties": false, "properties": {...} }` |
| `map` | `{ "type": "object", "required"?: [...], "properties"?: {...}, "additionalProperties": <values> }` |
| `array` | `{ "type": "array", minItems?, maxItems?, "items": <items> }` |
| `union` | `{ "anyOf": [ { "type": …, constraints… }, … ], default? }` |
| `ref` | `{ "$ref": "#/$defs/<name>", "x-cms-source"? }` |
| `reference` | see below |
| `raw` | the fragment verbatim |

**Key order** (fixed, so compiled schemas can be compared byte for byte): every node starts with `title`, then
`description` (each only when set), then its keywords in the order of the table above (`type` first where present;
`default` after the constraints; `x-cms-source` last; a `ref` is `title`, `description`, `$ref`, `x-cms-source`). A
`reference` is `title`, `description`, `type`, `x-cms-ref`, `required`, `additionalProperties`, `properties`, with
`properties.type` = `{ "enum": [...] }` and `properties.id` = `{ "type": "string", "pattern": <UUID> }`. The document
is `$schema`, `title`, `description`, `x-schema-version`, the root's keywords, `$defs`. For comparisons the schema is
serialized as `JSON.stringify(schema, null, 2) + "\n"` (UTF-8, LF; non-ASCII characters not escaped).

`required` lists the required fields in field order and is omitted when empty. `x-cms-source` (from `pickFrom`) is a string when it has one value, else an array (same as v3).

**Reference** (authoring):

```json
{
  "title": "Stone text",
  "type": "object",
  "x-cms-ref": ["grapheme"],
  "required": ["type", "id"],
  "additionalProperties": false,
  "properties": {
    "type": { "enum": ["grapheme"] },
    "id": { "type": "string", "pattern": "^[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{12}$" }
  }
}
```

`x-cms-ref` is always an array of the node's kinds in the canonical order `grapheme`, `word`, `sound` (for example
`["grapheme"]`, `["sound"]`, `["word","sound"]`), and equals `properties.type.enum`. The `id` pattern is the same for
every kind.

**Keywords every validator of the authoring schema must register** (annotations, no validate function):
`x-schema-version` (`schemaType: "string"`), `x-cms-source`, `x-cms-ref`.

### 5.2 Public schema (`publicSchema`)

Same as the authoring schema except:

- no `x-cms-source` and no `x-cms-ref` anywhere (only `x-schema-version` is registered by the app's validators);
- a `reference` with one kind compiles to `{ "$ref": "#/$defs/cms-<kind>" }`; with several, to
  `{ "anyOf": [ { "$ref": "#/$defs/cms-grapheme" }, { "$ref": "#/$defs/cms-word" }, { "$ref": "#/$defs/cms-sound" } ] }`
  (its kinds, canonical order); each with the node's `title`/`description`;
- `$defs` gains the reserved definitions of §5.3, **appended after the app's own definitions**, in the order
  `cms-grapheme`, `cms-word`, `cms-sound`, `cms-grapheme-sound`, each only when used: a kind's definition when a
  reference field allows that kind, and `cms-grapheme-sound` when `cms-grapheme` or `cms-word` is included (`cms-sound`
  does not use it). When the app has no definitions, `$defs` holds only these. The `cms-` prefix is reserved
  (definition names cannot use it).

### 5.3 The reserved public definitions (exact JSON)

These are pinned: the API compiler emits exactly this JSON (serialized as in §5.1) and ftm-cms's
`scripts/content-schema-public.js` (`CMS_DEFS`) emits the same; both projects test it byte for byte. Choices:

- every key of a projection is **required** (always present; a missing value is `null`, never an absent key);
- `audioUrl`, `imageUrl` and `phoneme.ipa` are `string | null` (`anyOf` string, null);
- ids use the UUID pattern;
- every object, including the nested ones (phoneme, `{ id, text }`, segments), is **open** (no
  `additionalProperties`): the CMS may add keys later; readers ignore unknown keys. Adding a key is therefore not a
  breaking change for readers; removing or renaming one, or making a value nullable, is, and needs a new contract
  version.

```json
{
  "cms-grapheme": {
    "title": "Grapheme",
    "description": "A grapheme picked in the CMS, resolved when the content was saved: its text, image and sounds. Open: the CMS may add keys; readers ignore unknown keys.",
    "type": "object",
    "required": [
      "type",
      "id",
      "text",
      "imageUrl",
      "sounds"
    ],
    "properties": {
      "type": {
        "title": "Kind",
        "enum": [
          "grapheme"
        ]
      },
      "id": {
        "title": "Grapheme id",
        "type": "string",
        "pattern": "^[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{12}$"
      },
      "text": {
        "title": "Text",
        "description": "The letter or letter group, e.g. \"a\" or \"sh\".",
        "type": "string",
        "minLength": 1
      },
      "imageUrl": {
        "title": "Image URL",
        "description": "Absolute URL of the grapheme image, or null when it has none.",
        "anyOf": [
          {
            "type": "string"
          },
          {
            "type": "null"
          }
        ]
      },
      "sounds": {
        "title": "Sounds",
        "description": "The grapheme's sounds, in the grapheme's sort order.",
        "type": "array",
        "items": {
          "$ref": "#/$defs/cms-grapheme-sound"
        }
      }
    }
  },
  "cms-word": {
    "title": "Word",
    "description": "A word picked in the CMS, resolved when the content was saved: its text, recording and segments. Open: the CMS may add keys; readers ignore unknown keys.",
    "type": "object",
    "required": [
      "type",
      "id",
      "text",
      "audioUrl",
      "segments"
    ],
    "properties": {
      "type": {
        "title": "Kind",
        "enum": [
          "word"
        ]
      },
      "id": {
        "title": "Word id",
        "type": "string",
        "pattern": "^[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{12}$"
      },
      "text": {
        "title": "Text",
        "description": "The word, e.g. \"cat\".",
        "type": "string",
        "minLength": 1
      },
      "audioUrl": {
        "title": "Recording URL",
        "description": "Absolute URL of the recording (a CMS public audio link), or null when there is no recording yet. The game plays nothing for null.",
        "anyOf": [
          {
            "type": "string"
          },
          {
            "type": "null"
          }
        ]
      },
      "segments": {
        "title": "Segments",
        "description": "The graphemes of the word in word order, each with the grapheme sound it makes in this word.",
        "type": "array",
        "items": {
          "title": "Segment",
          "type": "object",
          "required": [
            "grapheme",
            "sound"
          ],
          "properties": {
            "grapheme": {
              "title": "Grapheme",
              "description": "The grapheme of this segment.",
              "type": "object",
              "required": [
                "id",
                "text"
              ],
              "properties": {
                "id": {
                  "title": "Grapheme id",
                  "type": "string",
                  "pattern": "^[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{12}$"
                },
                "text": {
                  "title": "Grapheme text",
                  "type": "string",
                  "minLength": 1
                }
              }
            },
            "sound": {
              "$ref": "#/$defs/cms-grapheme-sound"
            }
          }
        }
      }
    }
  },
  "cms-sound": {
    "title": "Sound",
    "description": "One sound of a grapheme (a grapheme-phoneme correspondence) picked in the CMS, with its recording and its grapheme. Open: the CMS may add keys; readers ignore unknown keys.",
    "type": "object",
    "required": [
      "type",
      "id",
      "phoneme",
      "audioUrl",
      "grapheme"
    ],
    "properties": {
      "type": {
        "title": "Kind",
        "enum": [
          "sound"
        ]
      },
      "id": {
        "title": "Sound id",
        "type": "string",
        "pattern": "^[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{12}$"
      },
      "phoneme": {
        "title": "Phoneme",
        "description": "The phoneme of the sound: its display label (for example \"/k/\") and its IPA symbol, or null.",
        "type": "object",
        "required": [
          "label",
          "ipa"
        ],
        "properties": {
          "label": {
            "title": "Phoneme label",
            "type": "string"
          },
          "ipa": {
            "title": "IPA",
            "description": "IPA symbol of the phoneme, or null when not set.",
            "anyOf": [
              {
                "type": "string"
              },
              {
                "type": "null"
              }
            ]
          }
        }
      },
      "audioUrl": {
        "title": "Recording URL",
        "description": "Absolute URL of the recording (a CMS public audio link), or null when there is no recording yet. The game plays nothing for null.",
        "anyOf": [
          {
            "type": "string"
          },
          {
            "type": "null"
          }
        ]
      },
      "grapheme": {
        "title": "Grapheme",
        "description": "The grapheme this sound belongs to.",
        "type": "object",
        "required": [
          "id",
          "text"
        ],
        "properties": {
          "id": {
            "title": "Grapheme id",
            "type": "string",
            "pattern": "^[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{12}$"
          },
          "text": {
            "title": "Grapheme text",
            "type": "string",
            "minLength": 1
          }
        }
      }
    }
  },
  "cms-grapheme-sound": {
    "title": "Grapheme sound",
    "description": "A sound inside a grapheme (sounds) or a word (segments): its phoneme and recording. Open: the CMS may add keys; readers ignore unknown keys.",
    "type": "object",
    "required": [
      "id",
      "phoneme",
      "audioUrl"
    ],
    "properties": {
      "id": {
        "title": "Sound id",
        "type": "string",
        "pattern": "^[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{12}$"
      },
      "phoneme": {
        "title": "Phoneme",
        "description": "The phoneme of the sound: its display label (for example \"/k/\") and its IPA symbol, or null.",
        "type": "object",
        "required": [
          "label",
          "ipa"
        ],
        "properties": {
          "label": {
            "title": "Phoneme label",
            "type": "string"
          },
          "ipa": {
            "title": "IPA",
            "description": "IPA symbol of the phoneme, or null when not set.",
            "anyOf": [
              {
                "type": "string"
              },
              {
                "type": "null"
              }
            ]
          }
        }
      },
      "audioUrl": {
        "title": "Recording URL",
        "description": "Absolute URL of the recording (a CMS public audio link), or null when there is no recording yet. The game plays nothing for null.",
        "anyOf": [
          {
            "type": "string"
          },
          {
            "type": "null"
          }
        ]
      }
    }
  }
}
```

## 6. Resolved documents and public projections

### 6.1 Public grapheme

```json
{
  "type": "grapheme",
  "id": "10000000-0000-4000-8000-000000000003",
  "text": "c",
  "imageUrl": "https://api.example.org/api/public/graphemes/10000000-0000-4000-8000-000000000003/image",
  "sounds": [
    {
      "id": "30000000-0000-4000-8000-000000000003",
      "phoneme": { "label": "/k/", "ipa": "k" },
      "audioUrl": "https://api.example.org/api/public/graphemes/10000000-0000-4000-8000-000000000003/sounds/30000000-0000-4000-8000-000000000003/audio"
    }
  ]
}
```

- `imageUrl`: absolute, `null` when the grapheme has no image. `sounds` (each a **grapheme sound**:
  `{ id, phoneme, audioUrl }`, schema `cms-grapheme-sound`): by the grapheme's sort order; `audioUrl`
  absolute, `null` when the sound has no audio; `phoneme.ipa` may be `null`.
- Every key above is always present (schema §5.3: all required).
- **Left out**: `notes` (editor-only), `languageCode` (the content's language), `createdAt`/`updatedAt` (audit),
  `hasImage`/`hasAudio` (same as a non-null URL), `sortOrder` (the array order), phoneme ids (internal).
- **Kept and why**: `id`s (stable keys to cache or de-duplicate across a document; they already appear in the public
  URLs), `type` (tells the kinds of a multi-kind field apart; equals the authoring encoding's `type`).

### 6.2 Public word

```json
{
  "type": "word",
  "id": "40000000-0000-4000-8000-000000000001",
  "text": "cat",
  "audioUrl": "https://api.example.org/api/public/words/40000000-0000-4000-8000-000000000001/audio",
  "segments": [
    {
      "grapheme": { "id": "10000000-0000-4000-8000-000000000003", "text": "c" },
      "sound": { "id": "30000000-0000-4000-8000-000000000003", "phoneme": { "label": "/k/", "ipa": "k" }, "audioUrl": "https://…/sounds/…/audio" }
    }
  ]
}
```

`audioUrl` absolute or `null`; `segments` in word order (the segment's grapheme `{ id, text }` and its grapheme sound,
§6.1). Left out as for graphemes.

### 6.3 Public sound (a referenced sound)

```json
{
  "type": "sound",
  "id": "30000000-0000-4000-8000-000000000003",
  "phoneme": { "label": "/k/", "ipa": "k" },
  "audioUrl": "https://api.example.org/api/public/graphemes/10000000-0000-4000-8000-000000000003/sounds/30000000-0000-4000-8000-000000000003/audio",
  "grapheme": { "id": "10000000-0000-4000-8000-000000000003", "text": "c" }
}
```

The grapheme sound of §6.1 plus `type` and its `grapheme` (`{ id, text }`), so a consumer knows which grapheme it
belongs to. `audioUrl` absolute or `null`. Left out: the grapheme's other sounds, image and notes; `sortOrder`;
phoneme ids; timestamps. A change to the grapheme's text changes this projection (the reference becomes outdated).

### 6.4 URLs

Absolute, built with `PUBLIC_API_BASE` (else the saving request's origin) **at save time**, like `publicUrl`. Routes:
`/api/public/graphemes/:graphemeId/sounds/:soundId/audio`, `/api/public/words/:wordId/audio` (v3) and, **new**,
`/api/public/graphemes/:graphemeId/image`: no credential, `Access-Control-Allow-Origin: *`, `Cache-Control: no-cache`
with a strong `ETag` (304 on `If-None-Match`), `Content-Type` the stored image type, 404 JSON when the grapheme is
unknown or has no image, 400 for a malformed id. Files are replaced in place (same URL).

### 6.5 Resolution on save

Applies to `POST /api/apps/:id/contents`, every `PATCH /api/apps/:id/contents/:contentId`, and re-resolve (§8.3):

1. `data` is validated against the app's **current** authoring schema (re-resolve: the pinned one). Problems → 422
   `CONTENT_INVALID` (as v2).
2. Each reference is checked: exists (`REFERENCE_NOT_FOUND`), belongs to the content's `langCode`
   (`REFERENCE_WRONG_LANGUAGE`; a sound through its grapheme). Problems → 422 `CONTENT_INVALID`, `details` = `[{ "path", "message", "code" }]` with
   the JSON Pointer of each reference (e.g. `/Levels/0/Puzzles/2/targetstones/0/StoneText`).
3. Stored: `data` (authoring, unchanged), the pinned version, the reference list, and the resolved document (each
   reference replaced by §6.1, §6.2 or §6.3).

### 6.6 Public content endpoint (changed)

`GET /api/public/contents/:contentId` — unchanged path, auth (none), CORS and `Cache-Control: no-store`. **The public
endpoint never serves an unresolved reference** (`{ type, id }`). What it serves:

| The content… | Response |
|---|---|
| has a resolved snapshot (`resolved` not null), current **or stale** | 200, the snapshot. A stale snapshot (§9 `snapshot-stale`, `changed`, …) is still served: published content changes only on an editor action, and the flags tell editors |
| has no references and no snapshot | 200, the authoring document `data` (it contains no `{ type, id }`) |
| has references but no snapshot at all | **409 `CONTENT_NOT_RESOLVED`**: `{ "error": { "code": "CONTENT_NOT_RESOLVED", "message": "Content <id> has references that were never resolved; an editor must re-resolve it" } }`. Only possible when the previous release (no resolution) created the content, or added references to one that had none, during a rollback window. Same CORS and `Cache-Control: no-store` as every response of this endpoint |
| does not exist | 404 (unchanged) |

"Has references" = the content has reference rows, or its authoring document holds a value at a `reference` field of
its version (the pinned one; for a content the previous release created, unpinned, the app's current one). 409 rather
than 503: the state is permanent until an editor acts, not a transient outage, so a retry does not help.

Header `X-Content-Schema-Version: <x-schema-version of the version the served document belongs to>` on 200 responses
(the pinned version; absent for legacy contents not pinned to a version). It **must** be listed in
`Access-Control-Expose-Headers` (with `*` origin): without it the header is invisible to the game's cross-origin
`fetch` (ftm-cms's CORS-enforced e2e test proves it).

## 7. Problems, warnings and error codes

### 7.1 Problem object (definition errors and warnings)

```json
{ "code": "DEPTH_EXCEEDED", "severity": "error", "message": "…", "path": "/a/[]/b", "at": "/root/fields/0/node/items", "depth": 9 }
```

`severity`: `error` (refuses a save), `warning`, `strong-warning`. `depth` only on depth problems. `path` may be absent
for problems not tied to an instance location (e.g. `SCHEMA_VERSION_INVALID`, `DEFINITION_UNUSED`).

| Code | Severity | When |
|---|---|---|
| `DEPTH_EXCEEDED` | error | container at depth ≥ 9 (§3.1) |
| `DEFINITION_CYCLE` | error | definitions refer to each other in a cycle |
| `DEFINITION_UNKNOWN` | error | `ref` (or a raw `$ref`) to a missing definition |
| `DEFINITION_NAME_INVALID` | error | name not matching §2.1 (or `cms-…`) |
| `KEY_DUPLICATE` / `KEY_INVALID` | error | §2.3 |
| `RANGE_INVALID` | error | a min above its max |
| `DEFAULT_INVALID` | error | a default that does not satisfy its node |
| `ENUM_INVALID` | error | empty, duplicate values, or over 500 |
| `UNION_INVALID` | error | < 2 or > 4 options, duplicate option types |
| `REFERENCE_TYPES_INVALID` | error | `to` empty, with duplicates, or with a kind other than `grapheme`, `word`, `sound` |
| `PICK_FROM_INVALID` | error | `pickFrom` on a `ref` whose definition is not a string, or empty/duplicates |
| `PATTERN_INVALID` / `PATTERN_UNSAFE` | error | §3.3 |
| `RAW_INVALID` | error | a raw fragment that does not compile, or contains `x-cms-ref` |
| `SCHEMA_VERSION_INVALID` | error | not a semantic version |
| `TOO_LARGE` | error | over 5,000 nodes or 200 definitions |
| `COMPILE_FAILED` | error | safety net: a compiled schema does not compile |
| `NESTING_DEEP` | warning | §3.1 |
| `NESTED_OBJECT_LISTS` | strong-warning | §3.1 |
| `DEFINITION_UNUSED` | warning | a definition no field uses |
| `IMPORTED_AS_RAW` | warning | import kept a fragment as-is (message lists the keywords) |
| `IMPORT_DROPPED_ANNOTATION` | warning | import dropped an annotation |
| `SCHEMA_VERSION_UNDERSTATES_CHANGE` | warning | `schemaVersion` is greater than the current one but a smaller bump than suggested (§3.4); no `path` |

A definition whose **shape** is wrong (unknown `type`, missing `key`, wrong value types, unknown keys) is a 400
`VALIDATION_ERROR` with Zod paths into the request body (`["definition","root","fields",3,"node","type"]`), before any
of the checks above.

### 7.2 HTTP error codes added or changed

| Status | `code` | Where | `details` |
|---|---|---|---|
| 422 | `SCHEMA_DEFINITION_INVALID` | save a version; deprecated create/patch/reload | `{ "errors": [Problem], "warnings": [Problem], "versionSuggestion": VersionSuggestion }` |
| 409 | `SCHEMA_REVISION_CONFLICT` | save with a stale `baseRevision` | `{ "currentRevision": 4 }` |
| 409 | `SCHEMA_VERSION_TAKEN` | `schemaVersion` used by an earlier version of the app | `{ "revision": 2 }` |
| 409 | `SCHEMA_VERSION_NOT_GREATER` | `schemaVersion` not greater than the current version's (§3.4) | `{ "currentSchemaVersion": "3.0.0", "suggested": "4.0.0" }` |
| 422 | `IMPORT_FAILED` | import refused (§4) | — |
| 422 | `SCHEMA_FETCH_FAILED` | one-time fetch failed (as v2 §4) | — |
| 422 | `CONTENT_INVALID` | content save / re-resolve | `[{ "path", "message", "code"? }]`; `code` = `REFERENCE_NOT_FOUND` \| `REFERENCE_WRONG_LANGUAGE` for reference problems |
| 409 | `CONTENT_NOT_RESOLVED` | public content endpoint: the content has references but no resolved snapshot (§6.6) | — |
| 409 | `REFERENCED` | delete of a grapheme (it or one of its sounds is referenced), a sound (it or its grapheme is referenced) or a word (it is referenced) | `{ "contentCount": 3 }` |
| 404 | `NOT_FOUND` | schema of an app with no version; unknown revision | — |

## 8. Endpoints

### 8.1 Schema versions (new)

| Method | Path | Role | Request | Response |
|---|---|---|---|---|
| GET | `/api/apps/:id/schema` | signed-in | — | 200 current `SchemaVersion`; 404 app unknown or no version yet |
| GET | `/api/apps/:id/schema/versions` | signed-in | — | 200 `[SchemaVersionSummary]`, newest first |
| GET | `/api/apps/:id/schema/versions/:revision` | signed-in | `revision` integer ≥ 1 (400 otherwise) | 200 `SchemaVersion`; 404 |
| POST | `/api/apps/:id/schema/versions` | admin | `{ "definition": Definition, "baseRevision": int \| null, "importedFrom"?: { "source": "import-upload" \| "import-app-url", "sourceUrl"?: string } }` | 201 `SchemaVersion` + `Location: /api/apps/:id/schema/versions/:revision`; 200 current `SchemaVersion` when the definition (canonical JSON) and `schemaVersion` equal the current version's (nothing saved); 400; 404 app; 409 `SCHEMA_REVISION_CONFLICT`, `SCHEMA_VERSION_TAKEN`, `SCHEMA_VERSION_NOT_GREATER`; 422 `SCHEMA_DEFINITION_INVALID` |
| POST | `/api/apps/:id/schema/check` | admin | `{ "definition": Definition }` | 200 `CheckResult`; 400 shape; 404 app. Never 422: errors are in the body |
| POST | `/api/apps/:id/schema/import` | admin | `{ "from": "upload", "schema": object }` or `{ "from": "app-url" }` | 200 `ImportResult`; 400; 404; 422 `IMPORT_FAILED`, `SCHEMA_FETCH_FAILED` |

```ts
interface SchemaVersionSummary {
  id: string; appId: string; revision: number; schemaVersion: string;
  source: 'builder' | 'import-upload' | 'import-app-url' | 'legacy'; sourceUrl: string | null;
  createdAt: string; createdBy: string;
  contentCount: number;          // contents pinned to this version
  current: boolean;
}
interface SchemaVersion extends SchemaVersionSummary {
  definition: Definition;        // §2
  compiled: object;              // §5.1 authoring schema
  publicSchema: object;          // §5.2
  warnings: Problem[];           // as computed at save time
  versionSuggestion: VersionSuggestion;   // §3.4, as computed at save time (against the version it replaced)
}
interface CheckResult {
  ok: boolean;                   // no error
  errors: Problem[]; warnings: Problem[];
  compiled: object | null; publicSchema: object | null;   // null when ok is false
  versionSuggestion: VersionSuggestion;   // §3.4, against the app's current version; computed even when ok is false
                                          // (shape-valid definitions only)
}
interface ImportResult extends CheckResult {
  definition: Definition;        // possibly with raw nodes; may not be saveable (ok false)
  source: 'import-upload' | 'import-app-url'; sourceUrl: string | null;
}
```

`baseRevision` is the revision the admin started from (`null` when the app has none). `schemaVersion` rules: §3.4
"Rules on save". The 422 `SCHEMA_DEFINITION_INVALID` details also carry `versionSuggestion`. The builder should
pre-fill `schemaVersion` with `versionSuggestion.suggested` and show `breakingChanges`.

### 8.2 Apps (changed)

| Method | Path | Change |
|---|---|---|
| GET | `/api/apps`, `/api/apps/:id` | `AppSummary` adds `schemaRevision: number \| null`, `schemaStatus: "current" \| "needs-import"`. `App.schema` = the current version's authoring schema (§5.1) (legacy apps: the stored schema). `App` adds `schemaProblems: Problem[]` (only when `needs-import`). `schemaUrl`, `schemaFetchedAt`: deprecated |
| POST | `/api/apps` | New body `{ name, url, definition }` → 201; saves revision 1 (`source: builder`); 422 `SCHEMA_DEFINITION_INVALID`. Deprecated bodies: `{ name, url, schema }` (import + save, `import-upload`) and `{ name, url }` (one-time fetch + import + save, `import-app-url`), both with the deprecation headers |
| PATCH | `/api/apps/:id` | `{ name?, url? }` unchanged. `schema` deprecated: import + save as a new version on the current revision (the §3.4 save rules apply: 409 `SCHEMA_VERSION_TAKEN` / `SCHEMA_VERSION_NOT_GREATER`). `definition` is not accepted here (use §8.1) |
| POST | `/api/apps/:id/schema/reload` | Deprecated: one-time fetch + import + save as a new version (same rules; an unchanged schema is a 200 no-op) |
| DELETE | `/api/apps/:id` | Also deletes its versions (still 409 while it has contents) |

Deprecation headers on each deprecated use: `Deprecation: @1792627200` (RFC 9745; 2026-10-22) and
`Link: </api/apps/:id/schema/versions>; rel="successor-version"`. `docs/openapi.yaml` marks them `deprecated: true`.
They are removed in a later release.

### 8.3 Contents (changed)

| Method | Path | Change |
|---|---|---|
| GET | `/api/apps/:id/contents` | `AppContentSummary` adds `schemaRevision: number \| null`, `schemaOutdated: boolean`, `referencesOutdated: boolean` |
| GET | `/api/apps/:id/contents/:contentId` | `AppContent` adds `resolvedAt: string \| null`, `outdatedReferences: OutdatedReference[]` |
| POST / PATCH | `/api/apps/:id/contents[/:contentId]` | Validation, references and storage per §6.5; 422 `CONTENT_INVALID` with reference codes |
| POST | `/api/apps/:id/contents/:contentId/resolve` | **New** (editor). No body. Rebuilds the resolved document from the stored `data` and the current graphemes, words and sounds; one content per call (a bulk action is a possible follow-up); keeps `data` and the pinned version; sets `updatedAt`/`updatedBy`/`resolvedAt`. 200 `AppContent`; 404; 422 `CONTENT_INVALID` |

```ts
interface OutdatedReference {
  path: string;                                  // JSON Pointer in data
  type: 'grapheme' | 'word' | 'sound'; id: string;
  reason: 'changed' | 'missing' | 'wrong-language' | 'snapshot-stale';
}
```

`data` stays the authoring document (references as `{type,id}`). The editor never edits the resolved document.

### 8.4 Public (changed / new)

- `GET /api/public/contents/:contentId`: §6.6.
- `GET /api/public/graphemes/:graphemeId/image`: new, §6.4.

### 8.5 Phonics (changed / new)

| Method | Path | Role | Change |
|---|---|---|---|
| DELETE | `/api/graphemes/:id` | editor | 409 `REFERENCED` when content references the grapheme or any of its sounds |
| DELETE | `/api/graphemes/:id/sounds/:soundId` | editor | 409 `REFERENCED` when content references the sound or its grapheme |
| DELETE | `/api/words/:id` | editor | 409 `REFERENCED` when content references the word |
| GET | `/api/graphemes/:id/usages` | signed-in | **New**. 200 `[Usage]`: references to the grapheme and to its sounds; 404 unknown grapheme |
| GET | `/api/graphemes/:id/sounds/:soundId/usages` | signed-in | **New**. 200 `[Usage]`: references to the sound and to its grapheme (what blocks deleting it); 404 unknown grapheme or sound, or a sound of another grapheme |
| GET | `/api/words/:id/usages` | signed-in | **New**. 200 `[Usage]`; 404 unknown word |

```ts
interface Usage {
  appId: string; appName: string; contentId: string; contentName: string; langCode: string;
  references: { path: string; type: 'grapheme' | 'word' | 'sound'; id: string }[];   // by path
}
```

Ordered by app name, content name, language. Deleting a sound's or word's audio or a grapheme's image stays allowed
(assumption A9, confirmed); such contents become `referencesOutdated` (`changed`).

## 9. Flags

| Flag | True when | Cleared by |
|---|---|---|
| `schemaOutdated` | the content is pinned to an older version than the app's current one, or not pinned (legacy) | an editor re-saves it (validated against the current version) |
| `referencesOutdated` | a reference's current projection differs from the snapshot (`changed`), its target is gone (`missing`) or in another language (`wrong-language`), or the snapshot is older than the content's last edit (`snapshot-stale`, e.g. edited by the previous release) | re-resolve (§8.3) or a re-save |

Comparisons ignore the URL base (a `PUBLIC_API_BASE` change flags nothing). Published content never changes without
an editor action: neither flag changes the public document by itself; a stale snapshot keeps being served (§6.6).
A content that has references but no snapshot at all is `referencesOutdated`, every reference with reason
`snapshot-stale`; its public endpoint answers 409 `CONTENT_NOT_RESOLVED` until an editor re-resolves or re-saves it.

## 10. What cl-cms-app does

- **Builder** (admin): edit the §2 tree (all node types except creating `raw`; `raw` shown read-only and deletable),
  named definitions, `schemaVersion`. Call `POST …/schema/check` for live errors and warnings (debounced) and show
  them at `at`/`path`, `strong-warning` more prominently. Show `versionSuggestion`: pre-fill `schemaVersion` with
  `suggested`, show the bump and list `breakingChanges` (and `additiveChanges`) at their paths before saving. Save
  with `POST …/schema/versions` and `baseRevision`; handle 409 `SCHEMA_REVISION_CONFLICT` (reload and merge),
  `SCHEMA_VERSION_TAKEN` and `SCHEMA_VERSION_NOT_GREATER` (offer `suggested`); show the
  `SCHEMA_VERSION_UNDERSTATES_CHANGE` warning.
- Reference node editor: `to` is any non-empty combination of grapheme, word and sound.
- **Import**: upload a JSON Schema file or "fetch once from the app URL" → `POST …/schema/import` → open the result in
  the builder with its warnings; save it (pass `importedFrom`).
- **Versions**: list, view (definition, compiled schemas, warnings, pinned content count).
- **Content form**: render `app.schema` (the authoring schema) with rjsf as now; register `x-cms-ref` in the Ajv
  validator next to `x-schema-version` and `x-cms-source`. A node with `x-cms-ref` is **one picker** (not an object
  form) writing `{ "type", "id" }`, offering the content language's items of its kinds, **no free text**: graphemes,
  words, and sounds (one option per grapheme sound, labelled like `c — /k/`, playable when it has audio; ids from
  `GET /api/graphemes?language=` → `sounds[].id`). Show the chosen item's label. Nodes with `x-cms-source` keep today's free-text combobox.
- Show `CONTENT_INVALID` reference issues (`code`) on the matching fields.
- Content list and page: badges for `schemaOutdated` and `referencesOutdated`; on the content page list
  `outdatedReferences` and offer **Re-resolve** (editor) → `POST …/resolve`.
- Grapheme, sound and word pages: "Used in" from the usages endpoints (a grapheme's list includes its sounds'); on
  delete, handle 409 `REFERENCED` (show the count and link to the usages). Deleting audio or images stays allowed.
- App page: `schemaRevision`, `schemaStatus` (`needs-import` → prompt the admin to import), stop offering **Reload
  schema** and the create-by-fetch default (deprecated), keep `schemaUrl`/`schemaFetchedAt` display optional.

## 11. What ftm-cms does

- **ftm-dev designs content-schema 3.0.0** against this contract (as a JSON Schema 2020-12 file to import, or as a
  `cms-definition/1` document); an admin then imports or builds it in the builder. The API needs nothing more for it.
  Suggested shape: `StoneText` → reference `["grapheme"]`, `PromptText` → reference `["grapheme","word"]`,
  `PromptAudio` → reference `["sound"]` (one recording: the grapheme sound the prompt plays). Word levels whose prompt
  is a whole word may need the word's recording: `["sound","word"]` covers both; ftm-dev decides.
- The game reads the **public schema** of the app's current version (`GET /api/apps/:id/schema` → `publicSchema`, or a
  committed copy); its tests validate against it, registering only `x-schema-version`. It no longer needs to serve
  `content-schema.json` to the CMS.
- Where 2.1.0 had strings, 3.0.0 reference fields are objects (§6.1–§6.3): read `StoneText.text`; `PromptText.text`
  (and `PromptText.type` to tell a grapheme from a word); `PromptAudio.audioUrl` (a sound; `PromptAudio.grapheme.text`
  names its grapheme; `audioUrl` may be `null` when the sound has no recording yet, which the game must handle).
- Ignore unknown keys in public objects (they are open). The `cms-*` definitions in the generated public schema must
  equal §5.3 byte for byte (`CMS_DEFS` in `scripts/content-schema-public.js`); the API tests the same JSON.
- A 409 `CONTENT_NOT_RESOLVED` from the public content endpoint is a content error like a 404 (the game's error
  screen); the game never receives `{ type, id }` references.
- Read `X-Content-Schema-Version` from the cross-origin response: the API exposes it (`Access-Control-Expose-Headers`).
- Tell 2.x from 3.x documents by the `X-Content-Schema-Version` response header (or by shape), and keep 2.1.0 working
  until every content has moved (each content moves when an editor re-saves it under 3.0.0).
- Image URLs (`imageUrl`) follow the same CORS/caching rules as the audio URLs (v3 §5).
