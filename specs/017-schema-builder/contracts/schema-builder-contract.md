# Schema builder and resolved references — cross-project contract

Status: draft **v5.1** of the app-management contract (2026-10-23; v5.1 records what the API does where v5 was silent or
changed by decision: create without a schema, the deprecated import errors, one blocking entry per content, the order of
outdated reasons, adopted references; marked **[v5.1: app]**). v5: 2026-10-22. v4 history: revised with the user's answers to Q1–Q6
(sound references, the version suggestion and breaking changes §3.4, `SCHEMA_VERSION_NOT_GREATER`); revised after
ftm-cms built 3.0.0 (the public `cms-*` definitions pinned byte for byte in §5.3, the key order of compiled schemas fixed
in §5.1, the public endpoint never serves unresolved references §6.6). **v5** (spec session 4): one **active** schema
version per app, activation by an admin (§8.1a), **content versions** (§8.3), the public endpoint serves the active
version's content version (§6.6). Extends v3 (`specs/011-public-phonics-audio/contracts/app-management-contract.md`);
where they differ, this document wins.
Owner: orchestrator. Projects: `cl-cms-express-api/` (implements), `cl-cms-app/` (builder UI and content form; spec
`013-schema-builder`), `ftm-cms/` (reads resolved documents, content-schema 3.0.0; branch `cms-schema-3`). Spec:
`specs/017-schema-builder/spec.md`.

Conventions as before: every path is under the API origin; errors use the envelope
`{ "error": { "code", "message", "details?" } }`; dates are ISO 8601 strings; ids are UUIDs (400 when malformed).
Roles: **admin** = `ADMIN_ROLES`; **editor** = `EDITOR_ROLES` (editors and admins); **signed-in** = anyone signed in.

**Change markers**: **[v5: app]** changes what cl-cms-app (013) must do; **[v5: ftm]** changes what ftm-cms
(`cms-schema-3`) must do; **[v5: app, ftm]** both. Unmarked text is unchanged from v4.

---

## 0. Changes in v5 (for consumers)

| # | Change | Section | Affects |
|---|---|---|---|
| 1 | Saving a schema version does not activate it (except an app's first). New `POST …/schema/versions/:revision/activate` (admin), readiness and activation history | §8.1, §8.1a | app |
| 2 | `GET /api/apps/:id/schema` and `app.schema` are the **active** version (was "current" = latest) | §8.1, §8.2 | app, ftm |
| 3 | `SchemaVersionSummary.current` replaced by `active` and `latest`; adds `missingContentCount` | §8.1 | app |
| 4 | Version suggestion and save rules compare with the **latest** version: `VersionSuggestion.current` → `latest`; 409 details `currentRevision` → `latestRevision`, `currentSchemaVersion` → `latestSchemaVersion` | §3.4, §7.2 | app |
| 5 | `object` → `map` rule made explicit: `TYPE_WIDENED` plus field-by-field changes | §3.4 | app |
| 6 | Contents have **content versions**; create/update take `schemaRevision` (target, default active); a rename creates no version | §8.3 | app |
| 7 | New content-version endpoints: list, read, prepare (copy + validate against a target) | §8.3 | app |
| 8 | Re-resolve takes `{ schemaRevision? }` and creates a new content version; flags are per content version | §8.3, §9 | app |
| 9 | `AppContentSummary` / `AppContent` shapes change (`versions`, `version`, `previousReleaseEdit`, `publicStatus`; `schemaOutdated` compares with the active version) | §8.3, §9 | app |
| 10 | Public endpoint serves the content's live version for the **active** schema version; switching the active version switches every document of the app; new 409 `CONTENT_VERSION_MISSING` | §6.6 | app, ftm |
| 11 | `X-Content-Schema-Version` = the served content version's schema version (always the active one's when present) | §6.6 | ftm |
| 12 | `Usage` gains `contentVersionId`, `schemaRevision`, `schemaVersion`, `active`; inactive live versions count | §8.5 | app |
| 13 | New error codes `ACTIVATION_BLOCKED`, `CONTENT_VERSION_MISSING`, `SCHEMA_REVISION_UNKNOWN`, `CONTENT_VERSION_UNKNOWN` | §7.2 | app (ftm: `CONTENT_VERSION_MISSING`) |
| 14 | Deprecated `PATCH /api/apps/:id` with `schema` and `reload` no longer change the schema in use (they save an inactive version) | §8.2 | app |
| 15 | Local dev ports: API 5713 (standalone), frontend 5712; containers keep 3000 | §12 | app |
| 16 | **[v5.1]** `POST /api/apps` `{ name, url }` registers the app without a schema; nothing is fetched (was: deprecated one-time fetch). Fetching from the app URL is only the admin's explicit import (§4) or the deprecated reload | §8.2 | app |
| 17 | **[v5.1]** Deprecated create/patch/reload with a schema: 422 `IMPORT_FAILED` (cannot be imported) or 422 `SCHEMA_DEFINITION_INVALID` (imports with errors), no longer 400 | §7.2, §8.2 | app |
| 18 | **[v5.1]** New problem code `SCHEMA_MISSING` (an app without a schema) | §7.1 | app |
| 19 | **[v5.1]** One `BlockingContent` per content (`missing-version` wins); a fixed order of outdated reasons; adopted references are recorded even when they cannot be resolved | §8.1a, §9, §8.3.4 | app |

## 1. Summary of the change

- The CMS owns each app's schema as a **definition** (§2), saved as immutable numbered **versions**. The definition
  compiles to JSON Schema 2020-12: an **authoring schema** (the content form and its validation) and a **public
  schema** (the documents the app/game receives) (§5).
- **[v5: app, ftm]** Each app has exactly one **active** version once it has any. Saving does not activate (an app's
  first version is activated automatically); an admin activates a version and may switch back to an older one (§8.1a).
  The **latest** version (highest revision) is what the builder edits from and numbers after.
- The CMS no longer fetches `<appUrl>/content-schema.json` by itself, and **creating an app never fetches** **[v5.1]**:
  an app is created with a definition, or without a schema until an admin saves or imports one. A JSON Schema can be
  **imported** (upload, or a one-time fetch from the app URL on an admin's request) (§4). Old endpoints are deprecated,
  still working (§8.2).
- Reference fields store `{ "type", "id" }` in the authoring document (`type` = `grapheme`, `word` or `sound`). On save
  the API checks them and stores a **resolved document** where each reference is the full public grapheme, word or
  sound object (§6).
- **[v5: app, ftm]** Contents are versioned: each save stores a **content version** for one target schema version
  (default: the active one). The newest content version per schema version is **live**; the live version for the
  active schema version is **served** by the public content URL (the URL the CMS launch preview opens and the game
  loads). Activation is refused until every content has a live version for the target (§8.1a).
- The admin sets the schema version; the CMS **suggests** it (major / minor / patch from the changes since the latest
  version) and lists the breaking changes (§3.4). Versions only go up.
- Guardrails: depth warnings, a stronger warning for nested lists of objects, depth > 8 refused (§3).
- Content versions show **schema outdated** and **references outdated**; editors can **re-resolve** one content
  version at a time (§9). Referenced graphemes, sounds and words cannot be deleted (409) and have "where used" lists
  (§8.5).

### 1.1 Terms

| Term | Meaning |
|---|---|
| latest version | the app's schema version with the highest revision |
| active version | `apps.active_schema_id`: the one in use; `GET …/schema`, `app.schema` |
| content version | immutable: content, schema version (revision), authoring `data`, references, resolved snapshot, provenance, author, time |
| live content version | the newest content version of a content for one schema version |
| served content version | the live content version for the active schema version |
| superseded content version | a content version that is not live (a newer one exists for the same schema version) |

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
| `schemaVersion` | string | required; semantic version `MAJOR.MINOR.PATCH[-pre]` (`^(0\|[1-9]\d*)\.(0\|[1-9]\d*)\.(0\|[1-9]\d*)(-[0-9A-Za-z.-]+)?$`); compiles to top-level `x-schema-version`; set by the admin, suggested by the CMS (§3.4); unique per app and greater than the latest version (§3.4, §8.1) **[v5: app]** |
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
computed by comparing the definition with the app's **latest** version (the **old** definition) **[v5: app]**: the
highest revision, whether or not it is active. Version strings only go up; activating an older version does not change
the next number. A saved version stores the suggestion it was saved with.

```ts
interface VersionSuggestion {
  latest: string | null;             // [v5: app] was `current`: the latest version's schemaVersion; null when the app has none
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

**`object` ↔ `map` (explicit) [v5: app]**: `object` → `map` is `TYPE_WIDENED` at the node, **and** the map's named
`fields` are then compared with the object's fields by key exactly as between two objects, each difference listed as
its own change (`FIELD_REMOVED`, `REQUIRED_FIELD_ADDED`, `OPTIONAL_FIELD_ADDED`, `FIELD_NOW_REQUIRED`, a nested
`TYPE_CHANGED`, …). The bump is the strongest change found, so `object` → `map` with identical fields is `minor`, and with
a removed or newly required field it is `major`. A removed object field that the map's `values` would accept is still
`FIELD_REMOVED` (the comparison does not reason about `values`). Likewise `map` → `object` is `MAP_CLOSED` plus the
field-by-field changes. A map's `values` node is compared with the other map's `values` at `{}`; an object has no
`values`, so nothing is compared at `{}` for `object` → `map`.

**Breaking** (existing content valid under the old version may be invalid under the new one) → `major`:

| Code | Change |
|---|---|
| `FIELD_REMOVED` | a field (object field or map named field) of the old definition is gone (includes a rename). For an object this refuses documents that still have the key; for a map, the key's value now falls under `values` |
| `FIELD_NOW_REQUIRED` | an optional field becomes required |
| `REQUIRED_FIELD_ADDED` | a new field is required |
| `TYPE_CHANGED` | the node type changes, except the widenings listed as additive (e.g. `string` → `integer`, `number` → `integer`, `union` → a primitive, `array` → `object`, `enum` → `string` unless every old value is a string and the new string has no constraint, any node → or from `reference`) |
| `MAP_CLOSED` | `map` → `object` (other keys are no longer allowed); the fields are compared as well (above) |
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
| `TYPE_WIDENED` | `integer` → `number`; a primitive → a `union` with an option of that type whose constraints are not tighter; `enum` of strings → unconstrained `string`; `object` → `map` (its fields compared as above) |
| `CONSTRAINT_LOOSENED` | a min removed or lowered, a max removed or raised, a pattern removed |
| `ENUM_VALUE_ADDED` | a new enum value |
| `UNION_OPTION_ADDED` | a new union option type |
| `REFERENCE_KIND_ADDED` | a new kind in `to` |

**Annotation-only** → `patch`: anything else that makes the definitions differ (canonical JSON, ignoring
`schemaVersion`) without a breaking or additive change: `title`, `description`, `default`, `pickFrom`, field order,
named definitions renamed, added or removed without changing any expanded node. Annotation changes are not listed.

**Bump and suggested version**:

| `bump` | When | `suggested` (from `latest` = `X.Y.Z[-pre]`) |
|---|---|---|
| `initial` | the app has no version (new app, legacy `needs-import`) | `1.0.0` |
| `none` | the definitions are equal (ignoring `schemaVersion`) | `latest` |
| `patch` | annotation-only | `X.Y.(Z+1)` |
| `minor` | additive changes, no breaking change | `X.(Y+1).0` |
| `major` | at least one breaking change | `(X+1).0.0` |

A pre-release suffix of `latest` is dropped. Breaking means "for content valid under the old version"; it does not
look at the stored contents (a breaking change that no content hits still suggests `major`).

**Rules on save** (in this order; A2, A11, A13) **[v5: app]** (compare with the latest, not the active, version):

1. Same definition and same `schemaVersion` as the latest version → 200, nothing saved.
2. `schemaVersion` equal to any earlier version's of the app → 409 `SCHEMA_VERSION_TAKEN`.
3. An app with a version: `schemaVersion` not greater than the latest one by semantic-version precedence → 409
   `SCHEMA_VERSION_NOT_GREATER` with `{ latestSchemaVersion, suggested }`. **Refused rather than allowed**
   (assumption A11): games and caches compare versions to detect new content shapes.
4. Greater than latest, but the chosen version's own bump (`major` if `X` grew, `minor` if only `Y` grew, else
   `patch`) is smaller than `bump` (for example `3.1.0` after `3.0.0` with a breaking change) → saved, with the warning
   `SCHEMA_VERSION_UNDERSTATES_CHANGE` in the version's `warnings`; the check endpoint reports the same warning for the
   definition's `schemaVersion` (assumption A11: the suggestion is a heuristic and the admin may know no content is
   affected).
5. An app without a version accepts any valid `schemaVersion` (an import keeps its own, e.g. `2.1.0`).
6. **[v5: app]** A save never changes the active version, except that an app's first version is activated with it
   (recorded as an activation by the saver; `system` for the start-up import).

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

### 5.1 Authoring schema (`compiled`; `app.schema` is the active version's)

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

Applies to `POST /api/apps/:id/contents`, a `PATCH /api/apps/:id/contents/:contentId` that writes a content version,
re-resolve (§8.3), prepare (§8.3, checks only) and adoption (§8.3.4):

1. **[v5: app]** `data` is validated against the **target** schema version's authoring schema (the request's
   `schemaRevision`, default the active one; re-resolve: the content version's own). Problems → 422 `CONTENT_INVALID`
   (as v2).
2. Each reference is checked: exists (`REFERENCE_NOT_FOUND`), belongs to the content's `langCode`
   (`REFERENCE_WRONG_LANGUAGE`; a sound through its grapheme). Problems → 422 `CONTENT_INVALID`, `details` =
   `[{ "path", "message", "code" }]` with the JSON Pointer of each reference (e.g.
   `/Levels/0/Puzzles/2/targetstones/0/StoneText`).
3. **[v5: app]** Stored: a **new content version** with `data` (authoring, unchanged), the pinned schema version, the
   reference list, and the resolved document (each reference replaced by §6.1, §6.2 or §6.3; `null` when there are no
   references). It becomes the live version for its schema version; the content's versions for other schema versions
   are not touched.

### 6.6 Public content endpoint (changed)

`GET /api/public/contents/:contentId` — unchanged path, auth (none), CORS and `Cache-Control: no-store`. It is the
content's `publicUrl`: what the **CMS launch preview** opens and what the **game** loads (one rule for both). **The
public endpoint never serves an unresolved reference** (`{ type, id }`).

**[v5: app, ftm]** It serves the content's **served content version**: its live version for the app's **active**
schema version. When an admin activates another schema version, every content of the app switches to its live version
for that schema version (activation guarantees one exists, §8.1a); no content version is rewritten. What it serves:

| The content… | Response | `X-Content-Schema-Version` |
|---|---|---|
| has a served content version with a resolved snapshot (current **or stale**) | 200, the snapshot. A stale snapshot (§9 `snapshot-stale`, `changed`, `previous-release-edit`, …) is still served: published content changes only on an editor's save or re-resolve or an admin's activation | the served version's `schemaVersion` |
| has a served content version without references | 200, its authoring `data` (it contains no `{ type, id }`) | the served version's `schemaVersion` |
| has a served content version with references and no snapshot | **409 `CONTENT_NOT_RESOLVED`** (only for an adopted version whose references could not be resolved, §8.3.4) | — |
| **[v5]** has content versions, but none for the active schema version (created only for a not-yet-active version) | **409 `CONTENT_VERSION_MISSING`**: `{ "error": { "code": "CONTENT_VERSION_MISSING", "message": "Content <id> has no version for the active schema version <x.y.z>" } }` | — |
| has no content version at all (legacy, or written by the previous release and not adopted) and its stored document holds no reference (checked at the active version's `reference` fields) | 200, the stored document | absent |
| has no content version at all and its stored document holds references | **409 `CONTENT_NOT_RESOLVED`**: `{ "error": { "code": "CONTENT_NOT_RESOLVED", "message": "Content <id> has references that were never resolved; an editor must re-resolve it" } }` | — |
| does not exist | 404 (unchanged) | — |

Every 409 has the same CORS and `Cache-Control: no-store` as every response of this endpoint. 409 rather than 503: the
state is permanent until an editor or admin acts, so a retry does not help.

Header `X-Content-Schema-Version: <schemaVersion of the served content version>` on 200 responses served from a
content version **[v5: ftm]** (by construction, the active version's `schemaVersion`; it changes when an admin
activates another version). It **must** be listed in `Access-Control-Expose-Headers` (with `*` origin): without it the
header is invisible to the game's cross-origin `fetch` (ftm-cms's CORS-enforced e2e test proves it).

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
| `SCHEMA_MISSING` **[v5.1]** | error | the app has no schema yet (created with `{ name, url }`): an admin saves or imports a first version; only in `schemaProblems` |
| `SCHEMA_VERSION_UNDERSTATES_CHANGE` | warning | `schemaVersion` is greater than the latest one but a smaller bump than suggested (§3.4); no `path` |

A definition whose **shape** is wrong (unknown `type`, missing `key`, wrong value types, unknown keys) is a 400
`VALIDATION_ERROR` with Zod paths into the request body (`["definition","root","fields",3,"node","type"]`), before any
of the checks above.

### 7.2 HTTP error codes added or changed

| Status | `code` | Where | `details` |
|---|---|---|---|
| 422 | `SCHEMA_DEFINITION_INVALID` | save a version; deprecated create/patch/reload when the schema imports with errors **[v5.1]** | `{ "errors": [Problem], "warnings": [Problem], "versionSuggestion": VersionSuggestion }` |
| 409 | `SCHEMA_REVISION_CONFLICT` | save with a `baseRevision` that is not the latest | `{ "latestRevision": 4 }` **[v5: app]** (was `currentRevision`) |
| 409 | `SCHEMA_VERSION_TAKEN` | `schemaVersion` used by an earlier version of the app | `{ "revision": 2 }` |
| 409 | `SCHEMA_VERSION_NOT_GREATER` | `schemaVersion` not greater than the latest version's (§3.4) | `{ "latestSchemaVersion": "3.0.0", "suggested": "4.0.0" }` **[v5: app]** (was `currentSchemaVersion`) |
| 409 | `ACTIVATION_BLOCKED` **[v5: app]** | activate a version while contents are missing a version for it (§8.1a) | `{ "revision": 3, "blocking": [BlockingContent] }` |
| 422 | `IMPORT_FAILED` | import refused (§4), also by the deprecated create/patch/reload **[v5.1]** (was a 400 before v5) | — |
| 422 | `SCHEMA_FETCH_FAILED` | one-time fetch failed (as v2 §4) | — |
| 422 | `SCHEMA_REVISION_UNKNOWN` **[v5: app]** | content create/update/prepare/re-resolve with a `schemaRevision` the app does not have; or a `schemaRevision` on an app with no version | `{ "schemaRevision": 7 }` |
| 422 | `CONTENT_VERSION_UNKNOWN` **[v5: app]** | prepare `fromVersionId` or save `basedOnVersionId` that is not a version of this content | `{ "contentVersionId": "…" }` |
| 409 | `CONTENT_VERSION_MISSING` **[v5: app, ftm]** | public content endpoint: the content has no version for the active schema version (§6.6); `PATCH` without `data` or re-resolve for a target the content has no live version for (§8.3) | `{ "schemaRevision": 3 }` (not on the public endpoint) |
| 422 | `CONTENT_INVALID` | content save / re-resolve (prepare answers 200 with the issues in its body) | `[{ "path", "message", "code"? }]`; `code` = `REFERENCE_NOT_FOUND` \| `REFERENCE_WRONG_LANGUAGE` for reference problems |
| 409 | `CONTENT_NOT_RESOLVED` | public content endpoint: references without a resolved snapshot (§6.6) | — |
| 409 | `REFERENCED` | delete of a grapheme (it or one of its sounds is referenced), a sound (it or its grapheme is referenced) or a word (it is referenced), by a live content version of any schema version (§8.5) | `{ "contentCount": 3 }` |
| 404 | `NOT_FOUND` | schema of an app with no version; unknown revision; unknown content version; content detail with a `schemaRevision` the content has no live version for | — |

## 8. Endpoints

### 8.1 Schema versions

| Method | Path | Role | Request | Response |
|---|---|---|---|---|
| GET | `/api/apps/:id/schema` | signed-in | — | 200 the **active** `SchemaVersion` **[v5: app, ftm]** (was "current"); 404 app unknown or no version yet |
| GET | `/api/apps/:id/schema/versions` | signed-in | — | 200 `[SchemaVersionSummary]`, newest (highest revision) first |
| GET | `/api/apps/:id/schema/versions/:revision` | signed-in | `revision` integer ≥ 1 (400 otherwise) | 200 `SchemaVersion`; 404 |
| POST | `/api/apps/:id/schema/versions` | admin | `{ "definition": Definition, "baseRevision": int \| null, "importedFrom"?: { "source": "import-upload" \| "import-app-url", "sourceUrl"?: string } }` | 201 `SchemaVersion` + `Location: /api/apps/:id/schema/versions/:revision`, **not active** unless it is the app's first **[v5: app]**; 200 latest `SchemaVersion` when the definition (canonical JSON) and `schemaVersion` equal the latest version's (nothing saved); 400; 404 app; 409 `SCHEMA_REVISION_CONFLICT`, `SCHEMA_VERSION_TAKEN`, `SCHEMA_VERSION_NOT_GREATER`; 422 `SCHEMA_DEFINITION_INVALID` |
| POST | `/api/apps/:id/schema/check` | admin | `{ "definition": Definition }` | 200 `CheckResult`; 400 shape; 404 app. Never 422: errors are in the body |
| POST | `/api/apps/:id/schema/import` | admin | `{ "from": "upload", "schema": object }` or `{ "from": "app-url" }` | 200 `ImportResult`; 400; 404; 422 `IMPORT_FAILED`, `SCHEMA_FETCH_FAILED` |
| POST | `/api/apps/:id/schema/versions/:revision/activate` **[v5: app]** | admin | no body | §8.1a |
| GET | `/api/apps/:id/schema/versions/:revision/readiness` **[v5: app]** | signed-in | — | 200 `ActivationReadiness`; 404 |
| GET | `/api/apps/:id/schema/activations` **[v5: app]** | signed-in | — | 200 `[SchemaActivation]`, newest first; 404 app |

```ts
interface SchemaVersionSummary {
  id: string; appId: string; revision: number; schemaVersion: string;
  source: 'builder' | 'import-upload' | 'import-app-url' | 'legacy'; sourceUrl: string | null;
  createdAt: string; createdBy: string;
  contentCount: number;          // [v5: app] contents with a live content version for this schema version
  missingContentCount: number;   // [v5: app] contents without one (what blocks activating it)
  active: boolean;               // [v5: app] replaces `current`
  latest: boolean;               // [v5: app] the highest revision
}
interface SchemaVersion extends SchemaVersionSummary {
  definition: Definition;        // §2
  compiled: object;              // §5.1 authoring schema
  publicSchema: object;          // §5.2
  warnings: Problem[];           // as computed at save time
  versionSuggestion: VersionSuggestion;   // §3.4, as computed at save time (against the version that was latest then)
}
interface CheckResult {
  ok: boolean;                   // no error
  errors: Problem[]; warnings: Problem[];
  compiled: object | null; publicSchema: object | null;   // null when ok is false
  versionSuggestion: VersionSuggestion;   // §3.4, against the app's latest version; computed even when ok is false
                                          // (shape-valid definitions only)
}
interface ImportResult extends CheckResult {
  definition: Definition;        // possibly with raw nodes; may not be saveable (ok false)
  source: 'import-upload' | 'import-app-url'; sourceUrl: string | null;
}
```

`baseRevision` is the latest revision the admin started from (`null` when the app has none) **[v5: app]**: the builder
may load any version's definition (for example to start from the active one), but `baseRevision` is always the latest
revision it has seen. `schemaVersion` rules: §3.4 "Rules on save". The 422 `SCHEMA_DEFINITION_INVALID` details also carry
`versionSuggestion`. The builder should pre-fill `schemaVersion` with `versionSuggestion.suggested` and show
`breakingChanges`.

### 8.1a Activation **[v5: app]**

`POST /api/apps/:id/schema/versions/:revision/activate` (admin, no body):

| Case | Response |
|---|---|
| the version is already active | 200 `SchemaVersion`; nothing recorded |
| some contents block it (below) | **409 `ACTIVATION_BLOCKED`**, `details: { revision, blocking: [BlockingContent] }` listing **every** blocking content; nothing changes |
| otherwise | 200 `SchemaVersion` (`active: true`); an activation is recorded |
| unknown app or revision | 404; 400 malformed revision |
| editor, contributor | 403 |

**[v5.1]** Each blocking content is listed once; when both reasons apply, `missing-version` is given. Blocking contents: a content of the app with no live content version for the target (`missing-version`; includes
unversioned contents), or with an unadopted edit by the previous release (`previous-release-edit`, §8.3.4: activation
rewrites the columns that edit lives in). Stale snapshots and outdated references do **not** block (they are flags).

Atomically (the app row locked; blocking re-checked inside the transaction, so a content created meanwhile without a
version for the target makes it 409): the app's active version becomes the target; `apps.schema` / `schemaVersion`
become the target's compiled authoring schema / `schemaVersion`; each content's stored mirror (`data`,
`schema_version`, §8.3.4) becomes its live version for the target; a `SchemaActivation` row is inserted. No content
version is inserted or changed. Any older version can be activated again (switch back).

```ts
interface BlockingContent {
  contentId: string; name: string; langCode: string;
  reason: 'missing-version' | 'previous-release-edit';
}
interface ActivationReadiness {
  revision: number; active: boolean;
  ready: boolean;                // blocking is empty
  blocking: BlockingContent[];   // by name, language, id
}
interface SchemaActivation {
  id: string; appId: string;
  revision: number; schemaVersion: string;
  previousRevision: number | null;   // null for the app's first activation
  activatedAt: string; activatedBy: string;   // email; `system` for the start-up import
}
```

An app's first version is activated when it is saved (builder, import, deprecated create, start-up import); that
activation is listed with `previousRevision: null`.

### 8.2 Apps (changed)

| Method | Path | Change |
|---|---|---|
| GET | `/api/apps`, `/api/apps/:id` | `AppSummary` adds `schemaRevision: number \| null` (**[v5: app]** the **active** revision; `schemaVersion` is the active version's), `latestSchemaRevision: number \| null` **[v5: app]**, `schemaStatus: "current" \| "needs-import"`. `App.schema` = the **active** version's authoring schema (§5.1) (legacy apps: the stored schema). `App` adds `schemaProblems: Problem[]` (only when `needs-import`). `schemaUrl`, `schemaFetchedAt`: deprecated |
| POST | `/api/apps` | `{ name, url, definition }` → 201; saves revision 1 (`source: builder`), active; 422 `SCHEMA_DEFINITION_INVALID`. **[v5.1: app]** `{ name, url }` → 201: the app is registered **without a schema** and **nothing is fetched** (`schemaVersion: ""`, `schemaRevision` and `latestSchemaRevision` null, `schemaStatus: "needs-import"`, `schemaProblems: [SCHEMA_MISSING]`, no deprecation headers); content writes answer 422 `SCHEMA_REVISION_UNKNOWN` (`details: { "schemaRevision": null }`) until an admin saves a first version (§8.1, activated) or imports one (§4: upload, or a one-time fetch from the app URL). Deprecated: `{ name, url, schema }` (import + save, `import-upload`, revision 1 active; 422 `IMPORT_FAILED` when the schema cannot be imported, 422 `SCHEMA_DEFINITION_INVALID` when it imports with errors), with the deprecation headers |
| PATCH | `/api/apps/:id` | `{ name?, url? }` unchanged. `schema` deprecated: import + save as a new version on the latest revision (the §3.4 save rules apply: 409 `SCHEMA_VERSION_TAKEN` / `SCHEMA_VERSION_NOT_GREATER`). **[v5: app]** The new version is **not activated**: the schema in use does not change until an admin activates it. `definition` is not accepted here (use §8.1) |
| POST | `/api/apps/:id/schema/reload` | Deprecated: one-time fetch + import + save as a new version (same rules; an unchanged schema is a 200 no-op). **[v5: app]** Not activated |
| DELETE | `/api/apps/:id` | Also deletes its versions and activations (still 409 while it has contents) |

Deprecation headers on each deprecated use: `Deprecation: @1792627200` (RFC 9745; 2026-10-22) and
`Link: </api/apps/:id/schema/versions>; rel="successor-version"`. `docs/openapi.yaml` marks them `deprecated: true`.
They are removed in a later release.

`schemaStatus` is `needs-import` when the app has no version and its stored schema cannot be imported, or when its stored
`apps.schema` differs from its active version's compiled schema (written by the previous release) and cannot be
imported as a new version; `schemaProblems` says why. In the second case `app.schema` keeps the schema the previous
release wrote until an admin activates a version; contents are still validated and served from the active version.

### 8.3 Contents (changed) **[v5: app]**

A content (app, name, language) has **content versions**. Every write of a document creates one for a **target**
schema version, named by `schemaRevision` (default: the active revision). Content versions are immutable and kept
(append-only); the newest per schema version is **live**; the live one for the active version is **served** (§6.6).

| Method | Path | Role | Change |
|---|---|---|---|
| GET | `/api/apps/:id/contents` | signed-in | `[AppContentSummary]` (shape below) |
| GET | `/api/apps/:id/contents/:contentId` | signed-in | `AppContent`. Optional query `schemaRevision` (integer ≥ 1): the live version for that revision (404 `NOT_FOUND` when the content has none; 400 malformed). Without it: the served version, else the newest live version of any revision, else (unversioned) the stored document with `version: null` |
| POST | `/api/apps/:id/contents` | editor | `{ name, langCode, data, schemaRevision? }`: creates the content and its first content version for the target (default active; 422 `SCHEMA_REVISION_UNKNOWN`). An app without any version (legacy `needs-import`) validates against `apps.schema` and stores no content version, as before; `schemaRevision` is then 422 `SCHEMA_REVISION_UNKNOWN`. 201 `AppContent` showing the new version |
| PATCH | `/api/apps/:id/contents/:contentId` | editor | `{ name?, langCode?, data?, schemaRevision?, basedOnVersionId? }` (rules below). 200 `AppContent` showing the written version (or, rename only, as the detail without query) |
| DELETE | `/api/apps/:id/contents/:contentId` | editor | Also deletes its content versions and their references |
| GET | `/api/apps/:id/contents/:contentId/versions` | signed-in | **New**. 200 `[ContentVersionSummary]`, every content version (live and superseded), newest first |
| GET | `/api/apps/:id/contents/:contentId/versions/:versionId` | signed-in | **New**. 200 `ContentVersion`; 404 |
| POST | `/api/apps/:id/contents/:contentId/versions/prepare` | editor | **New**. `{ schemaRevision: int, fromVersionId?: string }` → 200 `PreparedContentVersion`; stores nothing (§8.3.2); 404 content; 422 `SCHEMA_REVISION_UNKNOWN`, `CONTENT_VERSION_UNKNOWN` |
| POST | `/api/apps/:id/contents/:contentId/resolve` | editor | **Changed**. Body `{ schemaRevision?: int }` (default active; an empty body is allowed). Re-resolves that revision's **live content version**: a new content version (`source: "re-resolve"`) with the same `data`, validated against the same schema version, references resolved now. 200 `AppContent` showing it; 404; 409 `CONTENT_VERSION_MISSING` when the content has no live version for the target (and nothing to adopt, §8.3.4); 422 `CONTENT_INVALID`, `SCHEMA_REVISION_UNKNOWN`. One content per call (a bulk action is a possible follow-up) |

**PATCH rules**:

- `data` given → a new content version for the target (`schemaRevision`, default active), validated and resolved per
  §6.5 in the resulting language. `basedOnVersionId` (optional) records where the editor started (any version of this
  content; else 422 `CONTENT_VERSION_UNKNOWN`).
- no `data`, `langCode` changed → a new content version for the target from the target's live version's `data`,
  references re-checked in the new language (422 when they do not belong to it); 409 `CONTENT_VERSION_MISSING` when
  the content has no live version for the target. The content's other live versions are not rewritten; their
  references in the old language show `wrong-language` (§9).
- only `name` (and/or an unchanged `langCode`) → the content is renamed; **no content version** is created.
- `schemaRevision` or `basedOnVersionId` without `data` and without a language change → 400 `VALIDATION_ERROR`.
- `name`/`langCode` uniqueness and existence errors as v2.

```ts
interface LiveContentVersion {                 // one per schema revision the content has a live version for
  id: string; schemaRevision: number; schemaVersion: string;
  createdAt: string; createdBy: string;
  active: boolean;                             // its schema version is the active one (= the served version)
  schemaOutdated: boolean;                     // its schema version is not the active one
  referencesOutdated: boolean;
}
interface AppContentSummary {                  // existing keys kept: id, appId, name, langCode, createdAt, updatedAt, publicUrl
  schemaVersion: string;                       // the served version's schemaVersion, else the stored document's (legacy)
  schemaRevision: number | null;               // the served version's revision; null when not served from a version
  versions: LiveContentVersion[];              // by schemaRevision ascending; [] when unversioned
  schemaOutdated: boolean;                     // no live content version for the ACTIVE schema version (unversioned included)
  referencesOutdated: boolean;                 // the served version's (false when there is none)
  previousReleaseEdit: boolean;                // §8.3.4
  publicStatus: 'served' | 'legacy' | 'not-resolved' | 'missing-version';   // what §6.6 answers: 200 from a version, 200 stored document, 409 CONTENT_NOT_RESOLVED, 409 CONTENT_VERSION_MISSING
}
interface AppContent extends AppContentSummary {
  data: Record<string, unknown>;               // the shown version's authoring document (see GET detail)
  version: ContentVersionSummary | null;       // the shown version; null for an unversioned content
  resolvedAt: string | null;                   // the shown version's (its createdAt when it has a snapshot)
  outdatedReferences: OutdatedReference[];     // the shown version's
  createdBy: string; updatedBy: string;
}
interface ContentVersionSummary {
  id: string; contentId: string;
  schemaRevision: number; schemaVersion: string;
  source: 'editor' | 're-resolve' | 'adopted';
  basedOnVersionId: string | null;
  createdAt: string; createdBy: string;
  live: boolean;                               // the newest for its schema version
  served: boolean;                             // live and its schema version is active
  schemaOutdated: boolean;                     // its schema version is not the active one
  hasReferences: boolean;
  resolvedAt: string | null;                   // null when it has no snapshot
}
interface ContentVersion extends ContentVersionSummary {
  data: Record<string, unknown>;               // authoring document
  referencesOutdated: boolean;                 // computed for live versions; false for superseded ones
  outdatedReferences: OutdatedReference[];     // [] for superseded ones
}
interface PreparedContentVersion {
  schemaRevision: number; schemaVersion: string;   // the target
  basedOnVersionId: string | null;             // the source version; null when copied from an unversioned content's stored document
  data: Record<string, unknown>;               // a verbatim copy of the source's authoring document
  ok: boolean;                                 // issues is empty
  issues: { path: string; message: string; code?: string }[];   // as CONTENT_INVALID details, against the target
}
interface OutdatedReference {
  path: string;                                // JSON Pointer in data
  type: 'grapheme' | 'word' | 'sound'; id: string;
  reason: 'changed' | 'missing' | 'wrong-language' | 'snapshot-stale';
}
```

`updatedAt`/`updatedBy` of a content change on every write by an editor (a new content version, a rename), not on
activation. `data` stays the authoring document (references as `{type,id}`). The editor never edits a resolved
document.

#### 8.3.1 Writing for a not-yet-active schema version

The form for target revision N is rendered from N's `compiled` (`GET …/schema/versions/N`), not from `app.schema`
(which is the active one). Saves pass `schemaRevision: N`. The public URL keeps serving the active version's content
version until an admin activates N (§8.1a); `GET …/schema/versions/N/readiness` lists the contents still missing a
version for N.

#### 8.3.2 Starting a content version for a new schema version (copy, then validate)

1. `POST …/contents/:contentId/versions/prepare` with `{ schemaRevision: N, fromVersionId? }`. Source: `fromVersionId`
   when given (any version of this content, live or superseded); else the served version; else the newest live
   version; else the stored document of an unversioned content (or of an unadopted previous-release edit, §8.3.4).
2. The API copies the source's `data` **verbatim** (no field is added, dropped or converted) and validates the copy
   against N exactly as a save would (§6.5 steps 1–2): `ok` and `issues`. Nothing is stored.
3. The editor opens N's form pre-filled with `data`, sees `issues` at their paths, fixes them (for FTM 2.1.0 → 3.0.0:
   re-pick every `StoneText`, `PromptText` and `PromptAudio` as a reference), and saves:
   `PATCH …/contents/:contentId` `{ schemaRevision: N, data, basedOnVersionId }`. When `ok` is true the copy can be
   saved unchanged.

#### 8.3.3 Re-resolve

Per content version: it rebuilds the live version of one schema version (default the active one) as a new content
version; flags (§9) are computed per content version. Superseded versions are never re-resolved.

#### 8.3.4 Previous-release writes and adoption

The previous release writes only `app_contents.data`, `schema_version`, `name`, `lang_code`, `updated_at`,
`updated_by` (the **mirror**: this release keeps it equal to the served content version, else the newest live one,
spec FR-017). This release records when it last wrote the mirror; a later `updated_at` means the previous release wrote it
(`previousReleaseEdit: true`). A content with no content version is **unversioned**. **Adoption** creates a content
version (`source: "adopted"`, `createdBy` = the stored `updated_by`) from the stored `data`, pinned to the app's schema
version whose `schemaVersion` equals the stored `schema_version`, with its references resolved (unresolved, `resolvedAt`
null, when they cannot be: §6.6 then answers 409 `CONTENT_NOT_RESOLVED`; **[v5.1]** its references are recorded all the
same, for the delete guards, usages and flags, with the fingerprint of their projection, or an empty one when the target is
missing or of another language, so they show as outdated). It is not re-validated (the writer validated
it against that schema). It happens at start-up, before this release's next write to that content, and on re-resolve;
it clears `previousReleaseEdit`. A content whose stored `schema_version` names no schema version of its app cannot be
adopted: it stays flagged (or unversioned) and blocks activation until the admin resolves the app's `needs-import`.

### 8.4 Public (changed / new)

- `GET /api/public/contents/:contentId`: §6.6.
- `GET /api/public/graphemes/:graphemeId/image`: new, §6.4.

### 8.5 Phonics (changed / new)

| Method | Path | Role | Change |
|---|---|---|---|
| DELETE | `/api/graphemes/:id` | editor | 409 `REFERENCED` when a live content version references the grapheme or any of its sounds |
| DELETE | `/api/graphemes/:id/sounds/:soundId` | editor | 409 `REFERENCED` when a live content version references the sound or its grapheme |
| DELETE | `/api/words/:id` | editor | 409 `REFERENCED` when a live content version references the word |
| GET | `/api/graphemes/:id/usages` | signed-in | **New**. 200 `[Usage]`: references to the grapheme and to its sounds; 404 unknown grapheme |
| GET | `/api/graphemes/:id/sounds/:soundId/usages` | signed-in | **New**. 200 `[Usage]`: references to the sound and to its grapheme (what blocks deleting it); 404 unknown grapheme or sound, or a sound of another grapheme |
| GET | `/api/words/:id/usages` | signed-in | **New**. 200 `[Usage]`; 404 unknown word |

**[v5: app]** "Live content version" = the newest content version of a content for one schema version, **active or
not**: re-activating that schema version would serve it, so its references must not dangle. Superseded versions do not
count. Contents deleted by the previous release do not count (their rows are swept at start-up). `contentCount` counts
distinct contents.

```ts
interface Usage {                                   // one per live content version that references the target
  appId: string; appName: string; contentId: string; contentName: string; langCode: string;
  contentVersionId: string; schemaRevision: number; schemaVersion: string;   // [v5: app]
  active: boolean;                                  // [v5: app] that schema version is the app's active one
  references: { path: string; type: 'grapheme' | 'word' | 'sound'; id: string }[];   // by path
}
```

Ordered by app name, content name, language, schema revision. Deleting a sound's or word's audio or a grapheme's image
stays allowed (assumption A9, confirmed); such content versions become `referencesOutdated` (`changed`).

## 9. Flags **[v5: app]** (per content version)

| Flag | On | True when | Cleared by |
|---|---|---|---|
| `schemaOutdated` | a content version | its schema version is not the app's active one | — (it is about the version; activating its schema version makes it false) |
| `schemaOutdated` | a content (summary/detail) | it has no live content version for the active schema version (unversioned included) | writing a version for the active schema version |
| `referencesOutdated` | a live content version | a reference's current projection differs from the snapshot (`changed`), its target is gone (`missing`) or in another language than the content (`wrong-language`), or the version has references and no snapshot (`snapshot-stale`) | re-resolve of that schema version (§8.3.3) or a new save for it |
| `referencesOutdated` | a content (summary) | its served version's flag; plus every reference of the served version gets `snapshot-stale` while `previousReleaseEdit` is true | as above, or adoption |
| `previousReleaseEdit` | a content | the previous release wrote the mirror after this release last did (§8.3.4) | adoption (start-up, next write, re-resolve) |

**[v5.1]** Each outdated reference has one reason, in this order: the target is gone (`missing`) or of another language
(`wrong-language`); else `snapshot-stale` when the version's snapshot is stale as a whole (references without a snapshot,
or the served version of a content with a pending previous-release edit); else `changed` when its projection differs.

Comparisons ignore the URL base (a `PUBLIC_API_BASE` change flags nothing). Published content never changes without an
editor's save or re-resolve or an admin's activation: no flag changes the public document by itself; a stale snapshot
keeps being served (§6.6). Flags of superseded content versions are not computed.

## 10. What cl-cms-app does

- **Builder** (admin): edit the §2 tree (all node types except creating `raw`; `raw` shown read-only and deletable),
  named definitions, `schemaVersion`. Call `POST …/schema/check` for live errors and warnings (debounced) and show
  them at `at`/`path`, `strong-warning` more prominently. Show `versionSuggestion`: pre-fill `schemaVersion` with
  `suggested`, show the bump and list `breakingChanges` (and `additiveChanges`) at their paths before saving. **[v5:
  app]** The baseline is the **latest** version (`versionSuggestion.latest`), also when the builder was opened from an
  older version. Save with `POST …/schema/versions` and `baseRevision` = the latest revision; handle 409
  `SCHEMA_REVISION_CONFLICT` (`latestRevision`; reload and merge), `SCHEMA_VERSION_TAKEN` and
  `SCHEMA_VERSION_NOT_GREATER` (`latestSchemaVersion`; offer `suggested`); show the
  `SCHEMA_VERSION_UNDERSTATES_CHANGE` warning. After a save, say that the version is saved but **not active**.
- Reference node editor: `to` is any non-empty combination of grapheme, word and sound.
- **Import**: upload a JSON Schema file or "fetch once from the app URL" → `POST …/schema/import` → open the result in
  the builder with its warnings; save it (pass `importedFrom`).
- **Versions** **[v5: app]**: list with `active`/`latest` badges, `contentCount`, `missingContentCount`; view
  (definition, compiled schemas, warnings). **Activate** (admin): show `GET …/readiness` (the blocking contents with
  their reason, linking to each), then `POST …/activate`; on 409 `ACTIVATION_BLOCKED` show `details.blocking`. Offer
  activating an older version (switch back) the same way. Show the activation history (`GET …/schema/activations`).
- **Content form** **[v5: app]**: render the **target** version's `compiled` with rjsf (default target: the active
  version = `app.schema`; any other revision: `GET …/schema/versions/:revision`); register `x-cms-ref` in the Ajv
  validator next to `x-schema-version` and `x-cms-source`. A node with `x-cms-ref` is **one picker** (not an object
  form) writing `{ "type", "id" }`, offering the content language's items of its kinds, **no free text**: graphemes,
  words, and sounds (one option per grapheme sound, labelled like `c — /k/`, playable when it has audio; ids from
  `GET /api/graphemes?language=` → `sounds[].id`). Show the chosen item's label. Nodes with `x-cms-source` keep today's
  free-text combobox. Saves send `schemaRevision`; a rename-only save sends no `data`.
- **Content versions** **[v5: app]**: on the content page, a schema-version switcher over `versions` (open
  `GET …/contents/:contentId?schemaRevision=N`); "Create version for N" → `POST …/versions/prepare` → open N's form
  pre-filled with `data`, show `issues`, save with `PATCH` `{ schemaRevision: N, data, basedOnVersionId }`; a history
  list from `GET …/versions`.
- Show `CONTENT_INVALID` reference issues (`code`) on the matching fields.
- Content list and page **[v5: app]**: badges for `schemaOutdated` (no version for the active schema version),
  `referencesOutdated` (served version), `previousReleaseEdit`, and `publicStatus` other than `served`; on the content
  page list `outdatedReferences` of the shown version and offer **Re-resolve** (editor) →
  `POST …/resolve` `{ schemaRevision }` of the shown version.
- **Launch preview**: unchanged (`publicUrl`); it shows the active version's content version. A content whose
  `publicStatus` is `missing-version` or `not-resolved` cannot be previewed (the app gets 409).
- Grapheme, sound and word pages: "Used in" from the usages endpoints (a grapheme's list includes its sounds'), **[v5:
  app]** one row per live content version with its schema version and whether it is active; on delete, handle 409
  `REFERENCED` (show the count and link to the usages). Deleting audio or images stays allowed.
- App page: `schemaRevision` (active), `latestSchemaRevision`, `schemaStatus` (`needs-import` → prompt the admin to
  import; **[v5.1]** for `SCHEMA_MISSING`, offer building the first version or importing one), stop offering **Reload
  schema**; creating an app sends a definition or nothing (the API never fetches on create), keep
  `schemaUrl`/`schemaFetchedAt` display optional.

## 11. What ftm-cms does

- **ftm-dev designs content-schema 3.0.0** against this contract (as a JSON Schema 2020-12 file to import, or as a
  `cms-definition/1` document); an admin then imports or builds it in the builder. The API needs nothing more for it.
  Suggested shape: `StoneText` → reference `["grapheme"]`, `PromptText` → reference `["grapheme","word"]`,
  `PromptAudio` → reference `["sound"]` (one recording: the grapheme sound the prompt plays). Word levels whose prompt
  is a whole word may need the word's recording: `["sound","word"]` covers both; ftm-dev decides.
- The game reads the **public schema** of the app's **active** version (`GET /api/apps/:id/schema` → `publicSchema`,
  or a committed copy) **[v5: ftm]**; its tests validate against it, registering only `x-schema-version`. It no longer
  needs to serve `content-schema.json` to the CMS.
- Where 2.1.0 had strings, 3.0.0 reference fields are objects (§6.1–§6.3): read `StoneText.text`; `PromptText.text`
  (and `PromptText.type` to tell a grapheme from a word); `PromptAudio.audioUrl` (a sound; `PromptAudio.grapheme.text`
  names its grapheme; `audioUrl` may be `null` when the sound has no recording yet, which the game must handle).
- Ignore unknown keys in public objects (they are open). The `cms-*` definitions in the generated public schema must
  equal §5.3 byte for byte (`CMS_DEFS` in `scripts/content-schema-public.js`); the API tests the same JSON.
- A 409 `CONTENT_NOT_RESOLVED` **or `CONTENT_VERSION_MISSING`** **[v5: ftm]** from the public content endpoint is a
  content error like a 404 (the game's error screen); the game never receives `{ type, id }` references.
- Read `X-Content-Schema-Version` from the cross-origin response: the API exposes it (`Access-Control-Expose-Headers`).
- **[v5: ftm]** Tell 2.x from 3.x documents by the `X-Content-Schema-Version` response header (or by shape). The
  documents of an app switch **all together** when an admin activates a schema version (activation requires every
  content to have a version for it), and an admin can **switch back** to 2.1.0 at any time; so the game must keep
  reading 2.1.0 documents as long as an app can be switched back to a 2.x version, not "until every content has moved".
  A legacy content not served from a content version has no header (treat as 2.x).
- Image URLs (`imageUrl`) follow the same CORS/caching rules as the audio URLs (v3 §5).

## 12. Local ports **[v5: app]**

The user's CMS block is 5710–5719, ftm-cms 5720–5729 (8080 and 4200 are not used). The standalone API (`npm run dev` /
`npm start` with `PORT` unset) listens on **5713**; the frontend dev server is **5712** and proxies `/api` to
`http://localhost:5713`. Inside containers the API listens on **3000** (the image sets `PORT=3000`; Cloud Run injects
its own `PORT`). The seeded FTM app URL is `http://localhost:5720/`. Older specs that mention 8080 stay as written.
