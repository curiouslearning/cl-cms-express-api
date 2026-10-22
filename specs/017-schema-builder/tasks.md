# Tasks: CMS schema builder

**Input**: [spec.md](spec.md), [plan.md](plan.md), [research.md](research.md), [data-model.md](data-model.md),
[contracts/schema-builder-contract.md](contracts/schema-builder-contract.md), [quickstart.md](quickstart.md)

**Do not start before `016-migration-rollback` is merged** (T001 needs its down-file check and round-trip test). The
open questions Q1–Q6 are answered (spec, Clarifications session 2) and folded into the tasks below.

One commit per task (constitution VIII): its code, its scenarios (written first and seen red), its `[X]` here.
`npm run typecheck`, `npm run lint`, `npm run test:coverage` (≥ 80%), `npm run build` and `npm run test:db` pass before
each commit. Subject `<type>(schema-builder): <TaskID> <summary>`, body `Spec: specs/017-schema-builder/tasks.md#<TaskID>`.
Every task that mounts or changes a route updates `docs/openapi.yaml` in the same commit (the contract test requires it).

Order: T001 → T002 → T003 → T004 → T005 → T006 → T007 → T008 → T009 → T010 → T011; T012 can run after T001; T013 after T009;
T014 after T010, T012, T013; T015 after T014; T016 after T013 and T012; T017 last. `[P]` = no file overlap with the
other `[P]` tasks of its phase.

## Phase 1: Schema and migration

- [ ] T001 [US1] [US4] Migration `0014_schema_builder` (expand) with its guarded down; new tables and columns in the
  schema code; records gain the new fields.
  - **Red first**: `apps.repository.feature` (mock and Postgres): a new app has `currentSchemaId` null; a new content
    has `schemaId`, `resolved`, `resolvedAt` null and keeps them through a patch that does not set them. 016's
    `migrations.service.feature` fails until the down file exists (seen red by generating the migration first).
  - **Add**: `appSchemaVersionsTable`, `appContentReferencesTable` and the four nullable columns in
    `src/features/apps/apps.schema.ts` (data-model.md); export them from `index.ts` and `src/shared/db/schema.ts`;
    `npm run db:generate -- --name schema_builder`; `drizzle/down/0014_schema_builder.sql` (data-model.md: reverse
    order, a guard per table/column, no `CASCADE`). Records and patches in `apps.repository.ts`; null fields in
    `apps.fixtures.ts`; mock and Postgres repositories carry the new columns. `test:db` round-trips 0014 (016's walk).

## Phase 2: Definition, guardrails, compiler, import (pure modules)

- [ ] T002 [US1] The definition format and its structural checks.
  - **Red first**: `apps.definition.service.feature`: every node type of contract §2 parses; unknown keys, unknown
    `type`, missing `key`, wrong value types → shape issues with paths; then the rule checks, one scenario per code:
    `KEY_DUPLICATE`, `KEY_INVALID` (empty, > 200, control character; spaces and any casing accepted),
    `DEFINITION_NAME_INVALID`, `DEFINITION_UNKNOWN`, `RANGE_INVALID` (each min/max pair), `ENUM_INVALID`,
    `UNION_INVALID`, `REFERENCE_TYPES_INVALID` (empty, duplicate, unknown kind; every combination of grapheme, word and
    sound accepted), `PICK_FROM_INVALID`, `SCHEMA_VERSION_INVALID`, `TOO_LARGE` (5,001 nodes;
    201 definitions), warning `DEFINITION_UNUSED`; each problem carries `at` (contract §7.1).
  - **Add**: `src/features/apps/apps.definition.ts` (Zod schema with recursive nodes, `Definition`/`DefinitionNode`
    types via `z.infer`, `Problem` type, `checkStructure(definition)`).

- [ ] T003 [P] [US1] Pattern safety (ReDoS) check.
  - **Red first**: `apps.pattern.service.feature`: FTM's two patterns pass; `PATTERN_INVALID` for a pattern that does
    not compile with `u` and for 513 characters; `PATTERN_UNSAFE` for `(a+)+`, `(\w*)*`, `(?:x{2,})+`, `(a|ab)*`,
    `(\d+){2,}`, `\1`, `\k<n>`; safe: `[a+]+` (quantifier chars inside a class), `\(a+\)+` (escaped parens),
    `(ab)+`, `(a{0,1})+`, `^-?[0-9]+$`.
  - **Add**: `src/features/apps/apps.pattern.ts` (`checkPattern(pattern) → { ok } | { ok: false, code, reason }`).

- [ ] T004 [P] [US3] Depth, nested object lists and cycles.
  - **Red first**: `apps.guardrails.service.feature`: depth counting per contract §3.1 (root 1; object, map, array add
    1; ref adds 0 and is measured per use; reference/union leaves); `NESTING_DEEP` per container at depth ≥ 4;
    `NESTED_OBJECT_LISTS` for an inner array of objects (also through refs and maps); `DEPTH_EXCEEDED` at 9 and not at
    8; `DEFINITION_CYCLE` direct and indirect; raw fragments counted structurally (`properties`, `items`, `anyOf`
    without a level, local `$ref`); problems in pre-order with `path` (`[]`, `{}`, `~0`/`~1` escaping) and `at`.
  - **Add**: `src/features/apps/apps.guardrails.ts` (`analyseDepth(definition) → Problem[]`).

- [ ] T005 [US1] Compile a definition to the authoring and public schemas; one `checkDefinition`.
  - **Red first**: `apps.compile.service.feature`: each node compiles as contract §5.1 (exact JSON per node type,
    key order, `required` order, `x-cms-source` string vs array, reference object with `x-cms-ref` in canonical kind
    order for each of the seven kind combinations); public schema per §5.2 (no `x-cms-*`; `cms-grapheme`, `cms-word`,
    `cms-sound`, `cms-grapheme-sound` `$defs` only when used; `anyOf` for several kinds);
    the key order of contract §5.1 (each node type, the document, a `ref` with `pickFrom`, a reference); the reserved
    `cms-*` definitions equal contract §5.3 **byte for byte** (serialized as §5.1) against
    `__tests__/fixtures/cms-public-defs.json`, a verbatim copy of the §5.3 JSON block, and are appended after the app's
    definitions in the order grapheme, word, sound, grapheme-sound, only as used (`cms-grapheme-sound` with grapheme or
    word; not with sound alone; `$defs` holding only them when the app has no definitions);
    both compile with Ajv 2020 strict; `DEFAULT_INVALID` (string default too short, enum default not a value, union
    default matching no option); `RAW_INVALID` (raw that does not compile; raw with `x-cms-ref`); `checkDefinition`
    returns `ok`, errors (structure, patterns, depth, compile) and warnings, and null schemas when not ok.
    `apps.json-schema.service.feature`: `x-cms-ref` is registered and never affects validation.
  - **Add**: `src/features/apps/apps.compile.ts` (`compileDefinition`, `checkDefinition`, the pinned `CMS_PUBLIC_DEFS`);
    `x-cms-ref` in `apps.json-schema.ts`; `__tests__/fixtures/cms-public-defs.json`.

- [ ] T006 [US1] Semantic-version precedence and the version suggestion (Q4).
  - **Red first**: `apps.versioning.service.feature`: precedence (`1.10.0` > `1.9.0`, `2.0.0` > `2.0.0-rc.1`,
    `2.0.0-rc.10` > `2.0.0-rc.9`, `2.0.0-alpha` < `2.0.0-beta`); `suggestVersion(current, next)` per contract §3.4: one
    scenario per breaking code (`FIELD_REMOVED` incl. a rename, `FIELD_NOW_REQUIRED`, `REQUIRED_FIELD_ADDED`,
    `TYPE_CHANGED` for each non-widening pair listed, `MAP_CLOSED`, `CONSTRAINT_TIGHTENED` for each min/max incl. inside
    a union option, `PATTERN_CHANGED` added/changed, `ENUM_VALUE_REMOVED`, `UNION_OPTION_REMOVED`,
    `REFERENCE_KIND_REMOVED`, `RAW_CHANGED`) → `major`, `(X+1).0.0`; one per additive code (`OPTIONAL_FIELD_ADDED`,
    `FIELD_NOW_OPTIONAL`, each `TYPE_WIDENED` case, `CONSTRAINT_LOOSENED` incl. a removed pattern, `ENUM_VALUE_ADDED`,
    `UNION_OPTION_ADDED`, `REFERENCE_KIND_ADDED`) → `minor`; annotation-only (title, description, default, pickFrom,
    field order, a definition renamed with equal expansion) → `patch` with no change listed; equal → `none`; no current
    → `initial`, `1.0.0`; a pre-release current is bumped from its base; changes in pre-order with `path` and `at`, a
    change inside a definition used twice listed at both paths; the chosen version's bump vs the suggestion →
    `SCHEMA_VERSION_UNDERSTATES_CHANGE`.
  - **Add**: `src/features/apps/apps.versioning.ts` (`compareVersions`, `suggestVersion`, `bumpOf`); `checkDefinition`
    takes the current definition and returns `versionSuggestion`.

- [ ] T007 [US2] Import JSON Schema 2020-12 into a definition; prove the FTM round trip.
  - **Red first**: `apps.import.service.feature`: each mapping row of contract §4 (one scenario per row, including
    `const`, map with named keys, union, `$ref` with `x-cms-source`, `x-cms-ref` back to `reference`); raw for each
    listed unmodelled keyword (smallest enclosing node, `IMPORTED_AS_RAW` naming the keywords); dropped annotations
    with `IMPORT_DROPPED_ANNOTATION`; refusals (`IMPORT_FAILED`: not an object, other `$schema`, does not compile,
    root not object/map). **FTM**: `import(ftm-content-schema.json)` equals `fixtures/ftm-definition.json`, has no raw
    node and exactly the warnings of contract §3.2; on the corpus (seeded starter, full English and Arabic files, ≥ 40
    mutations listed in research R5) the original and `compile(import(original))` give the same verdict for every
    document; `import(compile(d))` equals `d` for the FTM definition.
  - **Add**: `src/features/apps/apps.import.ts` (`importJsonSchema(schema) → ImportResult | IMPORT_FAILED`);
    `src/features/apps/fixtures/ftm-definition.json`; `__tests__/fixtures/ftm-english-full.json` and
    `ftm-arabic-full.json` (copied from `FeedTheMonsterJS/lang/<language>/ftm_<language>.json`, LF).

- [ ] T008 [US2] [US4] Byte-for-byte agreement with ftm-cms's 3.0.0 public schema (SC-009).
  - **Red first**: `apps.ftm-public-schema.service.feature`: importing ftm-cms's 3.0.0 authoring schema gives no error
    and no raw node; `compile(import(authoring)).publicSchema` serialized as contract §5.1 equals ftm-cms's
    `content-schema-3.0.0.public.json` byte for byte; its four `cms-*` definitions equal `cms-public-defs.json`; the
    authoring schema compiled back equals the imported file byte for byte (the import keeps the §5.1 key order). On a
    mismatch the failure prints the first differing JSON Pointer.
  - **Add**: `__tests__/fixtures/ftm-content-schema-3.0.0.json` and `ftm-content-schema-3.0.0.public.json`, verbatim
    copies (LF) of ftm-cms's `content-schema.json` and `schemas/content-schema-3.0.0.public.json` from the ftm-cms commit
    that ships 3.0.0 (today branch `ftm-cms-schema-3` @ `fbf20024`; the commit is named in a comment of the step file
    and in the commit body). When ftm-cms changes 3.0.x, the fixtures are refreshed and the test re-run; a difference in
    the `cms-*` part is a contract change for both projects.

## Phase 3: Versions (US1, US2, US7)

- [ ] T009 [US1] Schema versions in the repository; the seed has FTM version 1.
  - **Red first**: `apps.repository.feature` (mock and Postgres): `insertSchemaVersion` assigns revision 1, 2, … and
    sets the app's `currentSchemaId`, `schema`, `schemaVersion`, `updatedAt`; outcomes `not-found`, `conflict` (with the
    current revision) for a stale base, `version-taken` (with its revision), `version-not-greater` (with the current
    string; also for a pre-release of the current version); a first version with any valid string; `versionSuggestion`
    stored and returned; two concurrent inserts on the same base: one wins, one `conflict`; `listSchemaVersions` newest first with pinned content counts; `findSchemaVersion(appId, revision)`;
    `deleteApp` removes the versions; `pinLegacyContents` pins only null-pinned contents with the matching version
    string. Seed: the FTM app has version 1 (`legacy`, definition = `ftm-definition.json`, compiled = its compiled
    schema) and the starter content is pinned to it. **Ports**: the seeded FTM app URL is `http://localhost:5720/`
    (ftm-cms 5720–5729; 8080 and 4200 are off-limits): `apps.fixtures.ts` (value and comment) and every scenario that
    names the seed URL, its `schemaUrl` or a game origin (`apps.api.feature`, `phonics.public-audio.api.feature`, the
    URL examples of `apps.schema-fetcher.service.feature`) move to 5720; `grep -rn "localhost:8080\|:4200" src test docs`
    finds nothing.
  - **Add / change**: `apps.repository.ts`, `.mock.ts`, `.postgres.ts` (transaction with the app row locked
    `FOR UPDATE`), `apps.fixtures.ts`, `seedApps`, the scenarios above.

- [ ] T010 [US1] [US2] Schema endpoints: read, versions, save, check, import, with the version suggestion.
  - **Red first**: `apps.api.feature` / `apps.service.feature`: `GET …/schema` (current; 404 without a version);
    `GET …/schema/versions` and `…/versions/:revision` (400 for `0`/`x`, 404 unknown); `POST …/schema/versions` →
    201 + `Location`, revision 2, warnings returned; identical re-save → 200 current, no new row; 409
    `SCHEMA_REVISION_CONFLICT` with `currentRevision`; 409 `SCHEMA_VERSION_TAKEN`; 409 `SCHEMA_VERSION_NOT_GREATER` with
    `currentSchemaVersion` and `suggested`; a smaller bump than suggested → 201 with `SCHEMA_VERSION_UNDERSTATES_CHANGE`
    in `warnings`; check, import and save responses carry `versionSuggestion` (the FTM 3.0.0 change of the quickstart →
    `major`, `3.0.0`, the two `TYPE_CHANGED`); 422 `SCHEMA_DEFINITION_INVALID` with `{errors, warnings,
    versionSuggestion}` for depth 9, a cycle and an unsafe pattern; 400 for a malformed definition shape; editors and
    contributors get 403 on save/check/import, read 200; `POST …/schema/check` → 200 with `ok`/errors/warnings, never
    422; `POST …/schema/import` upload → 200 `ImportResult`, `from: app-url` uses the injected fetcher once (422
    `SCHEMA_FETCH_FAILED`, 422 `IMPORT_FAILED`); `importedFrom` recorded on save. App responses carry
    `schemaRevision` and `schemaStatus`. Content create/update validate against the current version (validator cache
    keyed by version id).
  - **Add / change**: `apps.service.ts` (or a split `apps.schema-versions.service.ts` composed by `index.ts`),
    `apps.routes.ts`, `apps.validation.ts`, `apps.types.ts`, `docs/openapi.yaml` (6 operations, schemas `Definition`,
    `SchemaVersion`, `SchemaVersionSummary`, `CheckResult`, `ImportResult`, `Problem`, `VersionSuggestion`, `Change`).

- [ ] T011 [US7] [US2] Deprecated paths through import + versions; `POST /api/apps` with `definition`; start-up legacy
  import (legacy mode confirmed, Q5).
  - **Red first**: `apps.api.feature`: `POST /api/apps` `{name,url,definition}` → 201, revision 1 `builder`;
    `{name,url,schema}` → revision 1 `import-upload` + `Deprecation`/`Link` headers; `{name,url}` → fetch + revision 1
    `import-app-url`; a schema that imports with errors → 422 `SCHEMA_DEFINITION_INVALID`; `PATCH` with `schema` → new
    version on the current revision + headers (409 `SCHEMA_VERSION_TAKEN` / `SCHEMA_VERSION_NOT_GREATER` when the
    imported version string breaks the rules); `POST …/schema/reload` → new version `import-app-url` + headers, an
    unchanged schema → 200 no-op.
    `apps.service.feature`: `importLegacySchemas` imports an app without a version (provenance `legacy`, by `system`),
    pins matching contents, is idempotent, imports again when `apps.schema` differs from the current compiled schema
    (written by the previous release) with a greater version string, leaves an app whose schema fails (an import error,
    or a taken / not-greater version string) as `needs-import` with `schemaProblems` and continues with the others;
    start-up never fails because of it; content saves of a `needs-import` app validate against `apps.schema`.
  - **Add / change**: `apps.service.ts`, `apps.routes.ts` (headers), `index.ts` (`importLegacySchemas` exported),
    `src/app.ts` (`startCms` calls it), `docs/openapi.yaml` (`deprecated: true` on the reload operation and on the
    `schema` request properties; `definition` on create).

## Phase 4: References (US4, US5, US6)

- [ ] T012 [P] [US4] Phonics public projection (graphemes, words, sounds) and the public grapheme image.
  - **Red first**: `phonics.service.feature`: `projectReferences(languageCode, refs, base)` returns contract §6.1, §6.2
    and §6.3 objects (sound order, null URLs, segments with grapheme text, a sound with its grapheme `{ id, text }`, no
    notes/timestamps/language), reports `not-found` and `wrong-language` per ref (a sound through its grapheme's
    language), reads each language's lists once. `phonics.api.feature`:
    `GET /api/public/graphemes/:id/image` without credentials, `Access-Control-Allow-Origin: *`, `Cache-Control:
    no-cache`, `ETag` and 304, stored `Content-Type`; 404 unknown/no image; 400 malformed id.
  - **Add / change**: `phonics.service.ts` (or `phonics.projection.ts`), `phonics.routes.ts` (public router gains the
    image route), `index.ts` (export `projectReferences` and the public types), `docs/openapi.yaml`.

- [ ] T013 [P] [US4] [US6] Content references in the repository.
  - **Red first**: `apps.repository.feature` (mock and Postgres): `insertContent(row, references)` stores the rows
    atomically (a refused insert stores none); `updateContent(id, patch, references)` replaces them, without
    `references` keeps them; `deleteContent` removes them; `listReferences(contentIds)` by content then path;
    `countReferences(targets)` counts distinct contents over several `{type, id}` (grapheme + its sounds);
    `findUsages(targets)` grouped per content with its `references` (`{path, type, id}`, by path), ordered by app name,
    content name, language; `sound` rows behave like the other kinds.
  - **Add / change**: `apps.repository.ts`, `.mock.ts`, `.postgres.ts`.

- [ ] T014 [US4] Resolve references on save; the public endpoint serves the resolved document.
  - **Red first**: `apps.references.service.feature`: collect references by walking definition + document (arrays,
    maps, refs, the three reference kinds and mixed `to`; paths as JSON Pointers with escaping); resolved document replaces exactly the
    references; fingerprint ignores the base and key order. `apps.api.feature`: create/patch with references → 201/200,
    `GET /api/public/contents/:id` returns the resolved document (contract §6) with `X-Content-Schema-Version` exposed
    through CORS; free text in a reference field → 422 `CONTENT_INVALID`; unknown id → `REFERENCE_NOT_FOUND` at its
    path (also a grapheme id given as `type: "sound"`); another language's grapheme, word or sound →
    `REFERENCE_WRONG_LANGUAGE`; a `type` not in the field's `to` → 422 (Ajv); a language change re-checks; the content is
    pinned to the version it was validated with. **Public endpoint (contract §6.6)**: a document without references
    stores `resolved` null and is served as `data`; a content whose `resolvedAt ≠ updatedAt` (seeded: edited by the
    previous release) serves its **last snapshot**, not `data`; a content whose fingerprints changed serves its last
    snapshot; a content with reference rows but `resolved` null (seeded) → 409 `CONTENT_NOT_RESOLVED` with
    `Access-Control-Allow-Origin: *` and `Cache-Control: no-store`, body without any `{ type, id }`; an unpinned content
    created by the previous release whose `data` holds references at the current version's reference fields (seeded, no
    reference rows) → 409 too; every resolved document of the suite validates against its version's public schema (one
    per reference kind, using the seeded phonics); no public response in the suite contains a `{ type, id }` reference (a step scans every
    public body, SC-010). **Header**: a 200 from origin `http://localhost:5720` carries `X-Content-Schema-Version` and
    `Access-Control-Expose-Headers` lists it (preflight and simple request); a legacy content not pinned to a version
    has no `X-Content-Schema-Version`.
  - **Add / change**: `src/features/apps/apps.references.ts`; `apps.service.ts` (ports `projectReferences`),
    `apps.routes.ts` (header), `src/app.ts` (wire the phonics port), `src/shared/http/cors.ts` (add
    `X-Content-Schema-Version` to `Access-Control-Expose-Headers`; required, not optional), `src/shared/http/errors.ts`
    (409 `CONTENT_NOT_RESOLVED`),
    `docs/openapi.yaml`.

- [ ] T015 [US5] Outdated flags and re-resolve (per content; no bulk action, Q3).
  - **Red first**: `apps.api.feature`: list and detail carry `schemaRevision`, `schemaOutdated` (after a new version;
    legacy content), `referencesOutdated`; detail `outdatedReferences` with `changed` (phoneme relabel, sound audio
    removed, word segments changed, grapheme text changed — which also flags references to its sounds —, a referenced
    sound's audio deleted, a grapheme image deleted), `missing` (target deleted behind the guard, seeded),
    `snapshot-stale` (also every reference of a content with references and no snapshot); a `PUBLIC_API_BASE` change
    flags nothing; the public document is unchanged in each case;
    `POST …/contents/:contentId/resolve` (editor; 403 contributor; 404) rebuilds the snapshot against the pinned
    version, clears the flag, keeps `data` and `schemaRevision`, updates `updatedAt`/`updatedBy`/`resolvedAt`; 422 when a
    target is now missing; re-resolving a `CONTENT_NOT_RESOLVED` content makes the public endpoint answer 200 with the
    snapshot.
  - **Add / change**: `apps.references.ts` (staleness per language pass), `apps.service.ts`, `apps.routes.ts`,
    `apps.types.ts`, `docs/openapi.yaml`.

- [ ] T016 [US6] Delete guards and usages (audio and image deletes stay allowed, Q2).
  - **Red first**: `phonics.api.feature`: deleting a referenced grapheme, a grapheme whose sound is referenced, a
    referenced sound, a sound of a referenced grapheme, or a referenced word → 409 `REFERENCED` with `contentCount`
    (distinct contents), nothing deleted; after the content drops the reference → 204;
    `GET /api/graphemes/:id/usages` (grapheme and its sounds' references), `/api/graphemes/:id/sounds/:soundId/usages`
    (the sound and its grapheme; 404 for a sound of another grapheme) and `/api/words/:id/usages` → usages (contract
    §8.5), `[]` when unused, 404 unknown, 400 malformed; deleting a referenced sound's or word's audio and a referenced
    grapheme's image is allowed (A9).
    `phonics.service.feature`: the guard runs before the repository delete.
  - **Add / change**: `phonics.service.ts` / `phonics.media.ts` (ports `countReferences(targets)`, `usagesOf(targets)`),
    `phonics.routes.ts`, `src/shared/http/errors.ts` (`ReferencedError`, 409 `REFERENCED`), `src/app.ts` (wire the
    apps ports into phonics), `docs/openapi.yaml`.

## Phase 5: Polish

- [ ] T017 Documentation and the quickstart walk-through.
  - **Change**: README (schema builder, deprecations), `docs/` pages that describe app schemas (any FTM app URL or game
    origin in them is `http://localhost:5720/`; 8080 and 4200 are not used; completed specs 010/011 keep their
    historical text), a pointer from
    `specs/011-public-phonics-audio/contracts/app-management-contract.md` to the v4 contract; run every step of
    `quickstart.md` against `npm run dev` and the Postgres stack and record the result in the commit body.
  - **SC-006 check**: run the previous release (the merged 016 head, `DATA_SOURCE=postgres`) against a database migrated
    to 0014 and used by this release (versions, references, a resolved content): list/get apps and contents, edit a
    content, `PATCH` a schema with a greater `x-schema-version`; then start this release again and confirm the content
    shows `snapshot-stale` and the patched schema was imported as a new version (research R15, R16); repeat with an
    unchanged version string and confirm the app shows `needs-import` and start-up succeeds. Record the result in the commit body.
