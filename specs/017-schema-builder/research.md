# Research: CMS schema builder

Decisions D1–D9 are the user's (spec). R1–R16 are the technical decisions that implement them.

## R1. Where the code lives

**Decision**: inside the existing `apps` feature, as new single-purpose modules next to `apps.json-schema.ts`:
`apps.definition.ts` (format, Zod schema, structural checks), `apps.compile.ts` (definition → JSON Schema),
`apps.import.ts` (JSON Schema → definition), `apps.guardrails.ts` (depth, nested lists, cycles), `apps.pattern.ts`
(ReDoS check), `apps.references.ts` (collect, resolve, fingerprint). The phonics feature gains the public projection,
the public image route, delete guards and usage routes; the two features meet only through ports wired in `src/app.ts`.

Why: versions, contents, pinning and references are all about an app's contents and must be written atomically with
the app and content rows (constitution V: atomic writes inside one repository). A separate `app-schemas` feature would
need cross-feature transactions.

Alternatives: a new feature `schema-builder` (rejected: the app's current version pointer and the content pin would
span two repositories); a shared library under `src/shared/` (rejected: constitution I forbids feature logic there).

## R2. The definition: a CMS-native tree, not JSON Schema

**Decision**: a typed node tree (contract §2): `object`, `map`, `array`, `string`, `integer`, `number`, `boolean`,
`enum`, `union`, `ref` (named definition), `reference` (grapheme/word), and `raw` (as-is fragment, import only). Object
fields are an ordered list of `{ key, required, node }`, so keys can be any string (spaces, any casing) and order is
the form's order. Named definitions live in `definitions` and are used through `ref` nodes.

Why: the builder edits a tree of fields with explicit types; JSON Schema allows many spellings of the same thing
(`const` vs one-value `enum`, `type` arrays, `$ref` siblings) that a builder UI cannot edit safely. A small closed set
is validated by one Zod schema and compiled deterministically.

Alternatives: store JSON Schema and let the builder edit it directly (rejected: every UI widget would have to cope
with arbitrary JSON Schema, and D2 asks for a CMS-native tree); a generic "keywords bag" per node (rejected: not
checkable).

## R3. Compiled output: two schemas per version

**Decision**: each version stores two compiled JSON Schema 2020-12 documents (contract §5):

- **authoring schema**: validates what editors save. Reference fields compile to a closed object `{ type, id }` with the
  annotation `x-cms-ref` (the list of allowed types). String fields with a picker hint keep the existing
  `x-cms-source` annotation. This is what `GET /api/apps/:id` returns as `schema`, so rjsf and the frontend's Ajv keep
  rendering and validating it; the frontend adds a widget for `x-cms-ref`.
- **public schema**: describes the resolved documents the app (game) receives. Reference fields compile to `$ref`s to
  the reserved definitions `cms-grapheme` / `cms-word` (both: `anyOf`). No `x-cms-*` keyword, so the game's validators
  need no keyword registration.

Both are stored (not recompiled on read) so a version stays byte-stable if the compiler changes later (immutability).

Why a new keyword instead of reusing `x-cms-source` for strict references: `x-cms-source` means "a free-text string
with suggestions" (contract v3 §5) and the current frontend renders it as a free-text combobox over a string value. A
strict reference has a different value shape (an object) and different rules (must exist, no free text). Reusing the
keyword would make the current frontend write strings where objects are required. Imported `x-cms-source` keeps its
meaning (D5 round trip).

Alternatives: one schema with `oneOf [reference, resolved object]` (rejected: lets authoring documents contain
hand-written "resolved" objects, which D7 forbids); compile on read (rejected: immutability and cost).

## R4. Reference encoding in authoring documents

**Decision**: `{ "type": "grapheme" | "word", "id": "<uuid>" }`, exactly these two keys. The resolved public object
starts with the same two keys (`type`, `id`) and adds the projection (contract §6), so a reader can treat both the same
way by `type`/`id`.

Why: explicit type for fields that accept either (ids are UUIDs from different tables; never infer the table from the
id); closed shape is checked by Ajv before the CMS looks anything up.

Alternatives: a bare UUID string (ambiguous for either-fields; indistinguishable from free text in a string field);
`{ "grapheme": "<id>" }` (a key per type: harder to validate with `required`, and differs from the resolved shape);
grapheme text instead of id (texts change; D7 says ids).

## R5. Import: JSON Schema → definition (D1, D5)

**Decision**: a recursive converter with a fixed mapping (contract §4). Anything that changes validation and is not in
the mapping makes the **smallest enclosing node** a `raw` node holding the original subschema verbatim (warning
`IMPORTED_AS_RAW` with the keywords). Pure annotations not modelled are dropped (warning `IMPORT_DROPPED_ANNOTATION`).
`$schema` must be absent or 2020-12; `$defs` become `definitions`; local `$ref: "#/$defs/<name>"` become `ref` nodes.
The imported result goes through the same checks as a builder save (R7, R8).

Proof of D5 (SC-001): `apps.import.service.feature` compiles the original FTM 2.1.0 schema and
`compile(import(original))` with the same Ajv setup and asserts identical verdicts on a corpus: the seeded starter
document, two full FTM language files (English, Arabic: RTL) copied into `__tests__/fixtures/`, and ≥ 40 targeted
mutations (each `required` key removed, each `type` violated, extra property at each closed object, each `minItems`,
`maxItems`, `minLength`, `minimum`, `pattern` and `enum` violated, `version` as boolean, `PromptFadeout` as `"4a"`,
`OtherAudios` with a non-URL extra key, …). It also asserts 0 raw nodes and that `import(compile(import(x)))` equals
`import(x)` (fixpoint). The imported FTM definition is committed as `fixtures/ftm-definition.json` (the mock seed's
version 1 and a fixture the frontend can copy); a test asserts it equals `import(ftm-content-schema.json)`.

FTM 2.1.0 uses only: `$schema`, `title`, `description`, `x-schema-version`, `type` (single), `required`,
`additionalProperties` (false or a schema), `properties`, `minLength`, `default`, `minItems`, `maxItems`, `items`,
`$ref` (with `title`, `description`, `x-cms-source` siblings), `$defs`, `minimum`, `anyOf` of primitives, `pattern`,
`enum` (no `type`), `x-cms-source`. All are in the mapping: `OtherAudios` (named keys + `additionalProperties` schema,
not closed) becomes a `map` with named fields; `version` and `PromptFadeout` become `union`s.

Alternatives: refuse unmodelled constructs (rejected: D5 asks to define what is imported as-is, and real schemas will
have some); convert `oneOf` to `union` (rejected: `oneOf` fails when two options match, `anyOf` does not; different
validation).

## R6. One-time fetch from the app URL

**Decision**: reuse `apps.schema-fetcher.ts` (same limits: GET, no credentials, 10 s, 5 MB, 3 redirects) only when an
admin asks: `POST /api/apps/:id/schema/import` with `{ "from": "app-url" }`. Nothing fetches on create, update or a
timer once the deprecated paths are removed (R14). The accepted SSRF risk of contract v2 §4 stays as it was (admin
only).

## R7. Depth and nested lists (D6)

**Decision**: walk the definition from the root, expanding `ref` nodes at each use, with a stack of definition names
for cycle detection.

- depth(root) = 1; entering an `object`, `map` or `array` node adds 1 (the node itself is at the new depth); entering a
  `ref` adds nothing (the referenced node counts); `reference`, `union` and primitives are leaves; a map's value node and
  named fields are children of the map; an array's item node is a child of the array.
- `raw` nodes are walked structurally: a subschema with `type` `object`/`array`, `properties`, `items`,
  `prefixItems`, `additionalProperties` (schema) or `patternProperties` is a container; `anyOf`/`oneOf`/`allOf`
  branches and local `$ref`s are followed without adding a level.
- `NESTING_DEEP` (severity `warning`): one per container at depth ≥ 4.
- `NESTED_OBJECT_LISTS` (severity `strong-warning`): one per array whose items are an object or map (through refs) and that
  has an ancestor array whose items are an object or map.
- `DEPTH_EXCEEDED` (error): one per container at depth ≥ 9 (D6: "> 8"); `DEFINITION_CYCLE` (error) when a definition
  is reached again while expanding itself (the depth would be unbounded).
- Each problem names `path` (the instance path template: keys JSON-Pointer-escaped, `[]` for array items, `{}` for map
  values) and `at` (JSON Pointer into the definition document of the node that causes it), so a definition used twice
  yields two problems with the same `at`.

FTM 2.1.0 yields: deepest depth 7; `NESTING_DEEP` at depth 4–7 for `/Levels/[]/LevelMeta` (4), `/Levels/[]/Puzzles`
(4), `/Levels/[]/Puzzles/[]` (5), `…/prompt` (6), `…/targetstones` (6), `…/foilstones` (6), `…/targetstones/[]` (7),
`…/foilstones/[]` (7); `NESTED_OBJECT_LISTS` for `/Levels/[]/Puzzles`, `…/targetstones`, `…/foilstones`. The exact list
is a scenario in `apps.guardrails.service.feature` and in the contract (§3.2), so the frontend can test against it.

Alternatives: count only arrays (D6 says objects and arrays); warn once per definition (the frontend needs the use
paths to highlight fields); limit depth on the compiled JSON Schema (loses the definition locations).

## R8. Structural checks of a definition

**Decision**: the Zod schema checks shapes and limits (FR-018); a second pass checks rules Zod cannot express, each an
error with a code (contract §7): duplicate or invalid keys, unknown definition names, invalid definition names
(`^[A-Za-z][A-Za-z0-9_]{0,63}$`, which excludes the reserved `cms-` prefix), min > max, defaults that do not match their
node (checked by compiling the node alone with Ajv), empty or duplicate enum values, unions with < 2 options or
duplicate option types, reference nodes with no or duplicate types, patterns (R9), raw fragments that do not compile
(compiled inside the whole document, so their `$ref`s resolve) and the final Ajv compile of both schemas (safety net,
`COMPILE_FAILED`). Unused definitions are a warning (`DEFINITION_UNUSED`).

## R9. Patterns and ReDoS (D4)

**Decision**: no new dependency. A pattern must (1) be at most 512 characters, (2) compile as `new RegExp(p, 'u')` (Ajv
2020 compiles patterns with the `u` flag), and (3) pass a conservative static check in `apps.pattern.ts` that tokenizes
the pattern (escapes, character classes and groups aware) and refuses:

- a quantifier with an upper bound > 1 (`*`, `+`, `{n,}`, `{n,m}` with m > 1) applied to a group whose body contains
  such a quantifier (nested quantifiers: `(a+)+`, `(\w*)*`, `(?:x{2,})+`);
- such a quantifier applied to a group whose body contains an alternation `|` (`(a|ab)*`);
- backreferences (`\1`, `\k<name>`).

Refusals are `PATTERN_INVALID` (does not compile, too long) or `PATTERN_UNSAFE` (with the reason). The check runs on
builder patterns, on imported patterns, and on every `pattern` and `patternProperties` key inside raw fragments.

FTM's `^\s*https?://\S+$` and `^-?[0-9]+$` pass.

Residual risk (accepted, admin-only, recorded in the contract): polynomial backtracking from adjacent overlapping
quantifiers (`\s*\s*$`) is not detected. Content bodies stay capped at 5 MB.

Alternatives: `re2`/RE2 binding (native build, forbidden by constitution V); `re2-wasm` (a new runtime dependency and a
second regex dialect that differs from what the frontend's Ajv runs); `safe-regex2` (a dependency for the same
star-height heuristic, which is ~100 lines here); running validation in a worker with a timeout (heavy, and the
pattern would still be stored).

## R10. Versions, pinning and concurrency (A1, A2)

**Decision**: `app_schema_versions` rows are insert-only. A save carries `baseRevision` (the revision the admin
edited; `null` for an app with no version). The repository, atomically with the insert: checks the app exists, the
current revision equals `baseRevision` (else `conflict`), the schema version string is not used by another version of
the app (else `version-taken`), assigns `revision = current + 1`, and updates the app's `current_schema_id`, `schema`
(compiled authoring schema), `schema_version` and `updated_at`. Saving a definition identical (canonical JSON) to the
current version with the same schema version string returns the current version (200, no new row).

A content save validates against the current version it read and stores that version's id (`schema_id`); a version
saved meanwhile does not affect it (the content is then "schema outdated").

## R11. Resolution, the resolved document and the public endpoint (D7)

**Decision**: on create and on every update (R-clarify: renames too), after Ajv validation:

1. Walk the definition and the document together to collect references `{ path, type, id }` (JSON Pointer paths with
   real keys and indexes). Only `reference` nodes produce them (raw fragments cannot contain references).
2. Ask the phonics port `projectReferences(languageCode, refs, base)` for the projections: it lists the language's
   graphemes, sounds, phonemes and words once, and looks up only the ids that are missing to tell "does not exist" from
   "another language".
3. Any failure → 422 `CONTENT_INVALID` with one issue per path, `code` `REFERENCE_NOT_FOUND` or
   `REFERENCE_WRONG_LANGUAGE`.
4. Build the resolved document: a deep copy of the authoring document with each reference replaced by its projection.
5. Store atomically: content row (`data`, `schema_id`, `schema_version`, `resolved` = the resolved document, or `null`
   when there are no references, `resolved_at` = `updated_at` = the save instant) and its reference rows (replacing the
   previous set) with each projection's fingerprint.

The public endpoint serves `resolved` when it is not null **and** `resolved_at = updated_at`; otherwise `data`
(no references, or the previous release edited the content: R15). It adds `X-Content-Schema-Version: <x-schema-version
of the pinned version>` (exposed through CORS) so the game can tell 2.x from 3.x documents without guessing.

URLs in projections are absolute with the public base at save time (A7), like `publicUrl`.

## R12. Fingerprints and the "references outdated" flag (D8)

**Decision**: fingerprint = SHA-256 (hex) of the canonical JSON (keys sorted) of the projection built with an empty base
(origin-relative URLs). Stale = for any reference row, the current projection is missing (`missing`), belongs to
another language (`wrong-language`), or its fingerprint differs (`changed`). Computed on read (A8):

- full content: `referencesOutdated` and `outdatedReferences: [{ path, type, id, reason }]`;
- content lists: `referencesOutdated` per content, one projection pass per language present in the list;
- `resolved_at ≠ updated_at` with references also counts as outdated (reason `snapshot-stale`, R15).

Why fingerprints and not `updatedAt`: a grapheme's `updatedAt` does not change when its sounds, their audio or their
phonemes change, yet the projection does; comparing the projection itself is exact and needs no change to phonics
writes.

Alternatives: a dirty flag set by phonics on every write (a cross-feature write port on many phonics paths; misses
phoneme renames unless every path calls it); `max(updatedAt)` over the grapheme, its sounds and phonemes (needs the
same reads as the fingerprint and is less exact).

Re-resolve (`POST …/contents/:contentId/resolve`, editor): rebuilds the resolved document and the reference rows from
the stored authoring document, keeps `data` and `schema_id`, sets `resolved_at = updated_at = now`, `updated_by` = the
editor. Failures (a target now missing or in another language) → 422 like a save.

## R13. Delete guards and "where used" (D8)

**Decision**: `app_content_references` has an index on `(ref_type, target_id)`. Phonics gets two ports from apps:
`countReferences(type, ids)` and `usagesOf(type, id)`.

- Delete grapheme: refused (409 `REFERENCED`) when content references the grapheme. Delete sound: refused when content
  references its grapheme (the sound is part of the grapheme's projection). Delete word: refused when content
  references it. Phonemes are already protected by their sounds; a referenced word's segment sounds are already
  protected by phonics' segment guard.
- Usages: `GET /api/graphemes/:id/usages`, `GET /api/words/:id/usages` (signed-in) list
  `{ appId, appName, contentId, contentName, langCode, paths[] }`.

Without foreign keys (constitution V), a delete and a concurrent content save can race (the save checked existence just
before the delete). Accepted: the content then shows a `missing` reference; its public snapshot is unchanged. The guard
check and the delete are one repository call in phonics, so two deletes cannot race each other.

## R14. Retiring the old endpoints (D1, expand/contract)

**Decision**: this release (expand):

- `POST /api/apps` accepts `{ name, url, definition }` (new) or the deprecated `{ name, url, schema }` / `{ name, url }`
  (fetch). The deprecated forms import the schema and save it as revision 1 (provenance `import-upload` /
  `import-app-url`); import errors are 422 like a save.
- `PATCH /api/apps/:id` with `schema` (deprecated): imports and saves a new version (base = current revision).
- `POST /api/apps/:id/schema/reload` (deprecated): one-time fetch + import + save as a new version.
- Each deprecated use answers `Deprecation: true` and a `Link: <…/schema/versions>; rel="successor-version"` header;
  `docs/openapi.yaml` marks the operations or fields `deprecated: true`.
- `schemaUrl` and `schemaFetchedAt` stay in app responses, deprecated.

A later release (contract) removes the deprecated forms, the fetch on create, `schemaFetchedAt` and the
`apps.schema_fetched_at` column (its own migration and guarded down).

## R15. Migration 0014 and the previous release (016 rules)

**Decision**: one expand migration `0014_schema_builder` (generated by `db:generate`):

- new tables `app_schema_versions` and `app_content_references`;
- new nullable columns `apps.current_schema_id`, `app_contents.schema_id`, `app_contents.resolved`,
  `app_contents.resolved_at`;
- nothing dropped, renamed or tightened.

Its down `drizzle/down/0014_schema_builder.sql` drops the four columns and the two tables, each with a guard (contract
in data-model.md). The 016 round-trip test covers it automatically.

The previous release on the new schema: it ignores the new tables and columns. It still reads `apps.schema` (kept equal
to the current compiled authoring schema, R10) and `app_contents.data` (the authoring document). If it edits a content,
it writes `data` and `updated_at` but not `resolved`/`resolved_at`; the new release detects `resolved_at ≠ updated_at`,
serves `data` on the public endpoint (what the previous release served) and flags the content until re-resolved. If it
saves a schema through its `PATCH`/reload, it writes `apps.schema` without a version; the start-up import (R16) treats
an app whose `schema` differs from its current version's compiled schema as needing a legacy import and creates a new
version from it.

**Trade-off to note for devops**: the start-up import (R16) writes `app_schema_versions` rows on every database at the
first start of this release, so a schema rollback past 0014 always finds data in a guarded table and needs
`--allow-data-loss` (exit 3 otherwise). Per the 016 runbook the deploy script then leaves the schema forward, which is
safe: the previous release works on it (above). The data such a rollback would lose is the version history and resolved
snapshots; the current compiled schema survives in `apps.schema`.

## R16. Start-up legacy import (D1, FR-016)

**Decision**: `startCms` calls `importLegacySchemas()`: for each app whose `current_schema_id` is null, or whose
`schema` differs from its current version's compiled authoring schema (R15), import `apps.schema` and save it with
provenance `legacy` (base = current revision). Then pin every content of that app whose `schema_id` is null and whose
`schema_version` equals the imported version's string. Idempotent; each app is its own transaction; one app's failure
is logged and does not stop the others or the start-up. An app that fails stays legacy: content saves validate against
`apps.schema` as before, and `GET /api/apps/:id` reports `schemaStatus: "needs-import"` with `schemaProblems` (the
import errors, recomputed on read).
