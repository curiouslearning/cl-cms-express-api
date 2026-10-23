# Tasks: CMS schema builder

**Input**: [spec.md](spec.md), [plan.md](plan.md), [research.md](research.md), [data-model.md](data-model.md),
[contracts/schema-builder-contract.md](contracts/schema-builder-contract.md) (v5), [quickstart.md](quickstart.md)

**Do not start before `016-migration-rollback` is merged** (T001 needs its down-file check and round-trip test). The
open questions Q1–Q6 are answered (spec, Clarifications session 2), and session 4 (active version, content versions,
activation, ports) is folded into the tasks below. Revised 2026-10-22 for session 4: the former T001–T017 were
renumbered and rewritten as T001–T021 (no task had been implemented).

One commit per task (constitution VIII): its code, its scenarios (written first and seen red), its `[X]` here.
`npm run typecheck`, `npm run lint`, `npm run test:coverage` (≥ 80%), `npm run build` and `npm run test:db` pass before
each commit. Subject `<type>(schema-builder): <TaskID> <summary>`, body `Spec: specs/017-schema-builder/tasks.md#<TaskID>`.
Every task that mounts or changes a route updates `docs/openapi.yaml` in the same commit (the contract test requires it).
Every task that changes the database schema ships its migration with a guarded down (016); this feature has exactly one
migration, in T001.

Order: T001 → T003 → T004 → T005 → T006 → T007 → T008 → T009 → T010 → T011; T002 any time; T012 after T001;
T013 after T010; T014 after T011, T012, T013; T015 after T014; T016 after T013; T017 after T015, T016; T018 after
T017; T019 after T018; T020 after T013, T012 (and after T018 for its sweep scenario); T021 last. `[P]` = no file overlap
with the other `[P]` tasks of its phase.

## Phase 1: Schema, migration, ports

- [X] T001 [US1] [US4] [US8] Migration `0014_schema_builder` (expand) with its guarded down; new tables and columns in
  the schema code; records gain the new fields.
  - **Red first**: `apps.repository.feature` (mock and Postgres): a new app has `activeSchemaId` null; a new content has
    `syncedAt` null and keeps it through a patch that does not set it. 016's `migrations.service.feature` fails until the
    down file exists (seen red by generating the migration first).
  - **Add**: `appSchemaVersionsTable`, `appSchemaActivationsTable`, `appContentVersionsTable` (identity `seq`),
    `appContentReferencesTable`, `apps.active_schema_id`, `app_contents.synced_at` in `src/features/apps/apps.schema.ts`
    (data-model.md: columns, constraints, indexes); export them from `index.ts` and `src/shared/db/schema.ts`;
    `npm run db:generate -- --name schema_builder`; `drizzle/down/0014_schema_builder.sql` (data-model.md: reverse
    order, a guard per table/column, no `CASCADE`). Records and patches in `apps.repository.ts` (record types omit
    `seq`); null fields in `apps.fixtures.ts`; mock and Postgres repositories carry the new columns. `npm run test:db`
    round-trips 0014 up → down → up (016's walk over every journal migration); the commit body records the run.

- [X] T002 [P] Standalone dev port 5713 (FR-022, A12).
  - **Red first**: `src/config/__tests__/env.feature`: with `PORT` unset the port is 5713 (was 3000); `env.steps.ts`
    default expectation 5713.
  - **Change**: `src/config/env.ts` (`PORT` default 5713); `.env.example` (`PORT=5713`, default and example lines);
    `README.md` ("listens on `PORT` (default 5713)"; the container line keeps `-p 3000:3000`), `env.README.md` (`PORT`
    row: default 5713, local 5713 "the SPA's Vite dev server on 5712 proxies here", containers 3000). The `Dockerfile`
    keeps `PORT=3000`, `EXPOSE 3000` and its health check (inside containers the API stays on 3000); the Cloud Run
    `PORT: "8080"` example in `deploy-env.service.feature` and older specs stay as written.

## Phase 2: Definition, guardrails, compiler, import (pure modules)

- [X] T003 [US1] The definition format and its structural checks.
  - **Red first**: `apps.definition.service.feature`: every node type of contract §2 parses; unknown keys, unknown
    `type`, missing `key`, wrong value types → shape issues with paths; then the rule checks, one scenario per code:
    `KEY_DUPLICATE`, `KEY_INVALID` (empty, > 200, control character; spaces and any casing accepted),
    `DEFINITION_NAME_INVALID`, `DEFINITION_UNKNOWN`, `RANGE_INVALID` (each min/max pair), `ENUM_INVALID`,
    `UNION_INVALID`, `REFERENCE_TYPES_INVALID` (empty, duplicate, unknown kind; every combination of grapheme, word and
    sound accepted), `PICK_FROM_INVALID`, `SCHEMA_VERSION_INVALID`, `TOO_LARGE` (5,001 nodes;
    201 definitions), warning `DEFINITION_UNUSED`; each problem carries `at` (contract §7.1).
  - **Add**: `src/features/apps/apps.definition.ts` (Zod schema with recursive nodes, `Definition`/`DefinitionNode`
    types via `z.infer`, `Problem` type, `checkStructure(definition)`).

- [X] T004 [P] [US1] Pattern safety (ReDoS) check.
  - **Red first**: `apps.pattern.service.feature`: FTM's two patterns pass; `PATTERN_INVALID` for a pattern that does
    not compile with `u` and for 513 characters; `PATTERN_UNSAFE` for `(a+)+`, `(\w*)*`, `(?:x{2,})+`, `(a|ab)*`,
    `(\d+){2,}`, `\1`, `\k<n>`; safe: `[a+]+` (quantifier chars inside a class), `\(a+\)+` (escaped parens),
    `(ab)+`, `(a{0,1})+`, `^-?[0-9]+$`.
  - **Add**: `src/features/apps/apps.pattern.ts` (`checkPattern(pattern) → { ok } | { ok: false, code, reason }`).

- [X] T005 [P] [US3] Depth, nested object lists and cycles.
  - **Red first**: `apps.guardrails.service.feature`: depth counting per contract §3.1 (root 1; object, map, array add
    1; ref adds 0 and is measured per use; reference/union leaves); `NESTING_DEEP` per container at depth ≥ 4;
    `NESTED_OBJECT_LISTS` for an inner array of objects (also through refs and maps); `DEPTH_EXCEEDED` at 9 and not at
    8; `DEFINITION_CYCLE` direct and indirect; raw fragments counted structurally (`properties`, `items`, `anyOf`
    without a level, local `$ref`); problems in pre-order with `path` (`[]`, `{}`, `~0`/`~1` escaping) and `at`.
  - **Add**: `src/features/apps/apps.guardrails.ts` (`analyseDepth(definition) → Problem[]`).

- [X] T006 [US1] Compile a definition to the authoring and public schemas; one `checkDefinition`.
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

- [X] T007 [US1] Semantic-version precedence and the version suggestion against the latest version (Q4, A13).
  - **Red first**: `apps.versioning.service.feature`: precedence (`1.10.0` > `1.9.0`, `2.0.0` > `2.0.0-rc.1`,
    `2.0.0-rc.10` > `2.0.0-rc.9`, `2.0.0-alpha` < `2.0.0-beta`); `suggestVersion(latest, next)` per contract §3.4: one
    scenario per breaking code (`FIELD_REMOVED` incl. a rename, `FIELD_NOW_REQUIRED`, `REQUIRED_FIELD_ADDED`,
    `TYPE_CHANGED` for each non-widening pair listed, `MAP_CLOSED`, `CONSTRAINT_TIGHTENED` for each min/max incl. inside
    a union option, `PATTERN_CHANGED` added/changed, `ENUM_VALUE_REMOVED`, `UNION_OPTION_REMOVED`,
    `REFERENCE_KIND_REMOVED`, `RAW_CHANGED`) → `major`, `(X+1).0.0`; one per additive code (`OPTIONAL_FIELD_ADDED`,
    `FIELD_NOW_OPTIONAL`, each `TYPE_WIDENED` case, `CONSTRAINT_LOOSENED` incl. a removed pattern, `ENUM_VALUE_ADDED`,
    `UNION_OPTION_ADDED`, `REFERENCE_KIND_ADDED`) → `minor`; **`object` ↔ `map` (contract §3.4, explicit)**: `object` →
    `map` with identical fields → `TYPE_WIDENED` only, `minor`; with one field removed → `TYPE_WIDENED` +
    `FIELD_REMOVED`, `major`; with a new optional field → `TYPE_WIDENED` + `OPTIONAL_FIELD_ADDED`, `minor`; `map` →
    `object` → `MAP_CLOSED` plus its field changes; annotation-only (title, description, default, pickFrom, field order,
    a definition renamed with equal expansion) → `patch` with no change listed; equal → `none`; no version → `initial`,
    `1.0.0`; a pre-release latest is bumped from its base; the result names `latest` (not `current`); changes in
    pre-order with `path` and `at`, a change inside a definition used twice listed at both paths; the chosen version's
    bump vs the suggestion → `SCHEMA_VERSION_UNDERSTATES_CHANGE`.
  - **Add**: `src/features/apps/apps.versioning.ts` (`compareVersions`, `suggestVersion`, `bumpOf`); `checkDefinition`
    takes the latest definition and returns `versionSuggestion`.

- [X] T008 [US2] Import JSON Schema 2020-12 into a definition; prove the FTM round trip.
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

- [X] T009 [US2] [US4] Byte-for-byte agreement with ftm-cms's 3.0.0 public schema (SC-009).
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

## Phase 3: Schema versions (US1, US2)

- [X] T010 [US1] Schema versions in the repository (saving never activates, except the first); the seed has FTM
  version 1, active.
  - **Red first**: `apps.repository.feature` (mock and Postgres): `insertSchemaVersion` assigns revision 1, 2, …; the
    **first** version also sets `activeSchemaId`, `schema`, `schemaVersion`, `updatedAt` and inserts an activation
    (`previousSchemaId` null, by the saver); a **second** version changes none of them and inserts no activation;
    outcomes `not-found`, `conflict` (with the **latest** revision) for a stale base, `version-taken` (with its
    revision), `version-not-greater` (with the **latest** string; also for a pre-release of the latest version, and when
    an older version is active and the string is greater than the active one but not the latest); a first version with
    any valid string; `versionSuggestion` stored and returned; two concurrent inserts on the same base: one wins, one
    `conflict`; `listSchemaVersions` newest first with `active`/`latest`, `contentCount` (contents with a live content version
    for it: 0 for every version until T013 seeds content versions) and `missingContentCount` (all the app's contents until
    then); `findSchemaVersion(appId, revision)`;
    `listActivations` newest first; `deleteApp` removes versions and activations. Seed: the FTM app has version 1
    (`legacy`, definition = `ftm-definition.json`, compiled = its compiled schema), active, with its activation by
    `system`. **Ports**: the seeded FTM app URL is `http://localhost:5720/` (ftm-cms 5720–5729; 8080 and 4200 are
    off-limits here): `apps.fixtures.ts` (value and comment) and every scenario that names the seed URL, its
    `schemaUrl` or a game origin (`apps.api.feature`, `phonics.public-audio.api.feature`, the URL examples of
    `apps.schema-fetcher.service.feature`) move to 5720; `grep -rn "localhost:8080\|:4200" src test docs` finds nothing.
  - **Add / change**: `apps.repository.ts`, `.mock.ts`, `.postgres.ts` (transaction with the app row locked
    `FOR UPDATE`), `apps.fixtures.ts`, `seedApps`, the scenarios above.

- [X] T011 [US1] [US2] Schema endpoints: active schema, versions, save, check, import, with the version suggestion
  against the latest.
  - **Red first**: `apps.api.feature` / `apps.service.feature`: `GET …/schema` → the **active** version (404 without a
    version); after saving revision 2 it is still revision 1; `GET …/schema/versions` (`active`, `latest`,
    `contentCount`, `missingContentCount`) and `…/versions/:revision` (400 for `0`/`x`, 404 unknown);
    `POST …/schema/versions` → 201 + `Location`, revision 2, `active: false`, warnings returned, `apps.schema`
    unchanged; identical re-save of the latest → 200, no new row; 409 `SCHEMA_REVISION_CONFLICT` with `latestRevision`;
    409 `SCHEMA_VERSION_TAKEN`; 409 `SCHEMA_VERSION_NOT_GREATER` with `latestSchemaVersion` and `suggested`; a smaller
    bump than suggested → 201 with `SCHEMA_VERSION_UNDERSTATES_CHANGE` in `warnings`; check, import and save responses
    carry `versionSuggestion` with `latest` (the FTM 3.0.0 change of the quickstart → `major`, `3.0.0`, the two
    `TYPE_CHANGED`); 422 `SCHEMA_DEFINITION_INVALID` with `{errors, warnings, versionSuggestion}` for depth 9, a cycle
    and an unsafe pattern; 400 for a malformed definition shape; editors and contributors get 403 on
    save/check/import, read 200; `POST …/schema/check` → 200 with `ok`/errors/warnings, never 422;
    `POST …/schema/import` upload → 200 `ImportResult`, `from: app-url` uses the injected fetcher once (422
    `SCHEMA_FETCH_FAILED`, 422 `IMPORT_FAILED`); `importedFrom` recorded on save. App responses carry `schemaRevision`
    (active), `latestSchemaRevision` and `schemaStatus`. `POST /api/apps` with `{name, url, definition}` → 201, revision
    1 `builder`, active. Content create/update keep validating against the active version (`apps.schema`; validator
    cache keyed by version id) until T014.
  - **Add / change**: `apps.service.ts` (or a split `apps.schema-versions.service.ts` composed by `index.ts`),
    `apps.routes.ts`, `apps.validation.ts`, `apps.types.ts`, `docs/openapi.yaml` (6 operations; `createApp` gains
    `definition`; schemas `Definition`, `SchemaVersion`, `SchemaVersionSummary`, `CheckResult`, `ImportResult`,
    `Problem`, `VersionSuggestion`, `Change`).

## Phase 4: Content versions and references (US4, US9)

- [X] T012 [P] [US4] Phonics public projection (graphemes, words, sounds) and the public grapheme image.
  - **Red first**: `phonics.service.feature`: `projectReferences(languageCode, refs, base)` returns contract §6.1, §6.2
    and §6.3 objects (sound order, null URLs, segments with grapheme text, a sound with its grapheme `{ id, text }`, no
    notes/timestamps/language), reports `not-found` and `wrong-language` per ref (a sound through its grapheme's
    language), reads each language's lists once. `phonics.api.feature`:
    `GET /api/public/graphemes/:id/image` without credentials, `Access-Control-Allow-Origin: *`, `Cache-Control:
    no-cache`, `ETag` and 304, stored `Content-Type`; 404 unknown/no image; 400 malformed id.
  - **Add / change**: `phonics.service.ts` (or `phonics.projection.ts`), `phonics.routes.ts` (public router gains the
    image route), `index.ts` (export `projectReferences` and the public types), `docs/openapi.yaml`.

- [X] T013 [US4] [US6] [US9] Content versions, references and the mirror in the repository.
  - **Red first**: `apps.repository.feature` (mock and Postgres): `insertContent(row, version, references)` stores the
    content, its first content version and its reference rows atomically (a refused insert stores none), mirror =
    the version, `syncedAt = updatedAt`; `insertContentVersion` for the same `(content, schema)` makes the new one live
    (highest `seq`, also for two inserts in the same millisecond), replaces that pair's reference rows and leaves the
    rows of the content's other schema versions; a version for a non-active schema leaves the mirror on the served
    version; with no served version the mirror follows the newest live one; `not-found`, `no-language`, `taken`;
    `updateContent` (rename) sets `syncedAt = updatedAt` and creates no version; `deleteContent` removes versions and
    rows; `listContentVersions` newest first with `live`; `findContentVersion`; `liveContentVersions(contentIds)`;
    `listReferences(versionIds)` by version then path; `countReferences(targets)` counts distinct contents over several
    `{type, id}` (grapheme + its sounds) across live versions of **every** schema version, active or not, and ignores
    superseded versions and rows whose content is gone; `findUsages(targets)` one item per live version (with
    `schemaRevision`, `schemaVersion`, `active`), ordered by app name, content name, language, revision;
    `unsyncedContents` lists unversioned contents and contents whose `updatedAt` ≠ `syncedAt` (seeded as edited by the
    previous release); `sweepOrphans` removes versions and rows of deleted contents and versions/activations of deleted
    apps; `listSchemaVersions` counts now reflect live versions. Seed: the English starter content has a content version
    for FTM revision 1 (no references, `resolved` null), synced. The T010/T011 scenarios that assert `contentCount` /
    `missingContentCount` of the seeded FTM version are updated in this commit (1 / 0) so the task stays green.
  - **Add / change**: `apps.repository.ts`, `.mock.ts`, `.postgres.ts`, `apps.fixtures.ts`, `seedApps`.

- [X] T014 [US4] [US5] Content saves create content versions for a target schema version and resolve references; the
  public endpoint serves the active version's content version.
  - **Red first**: `apps.references.service.feature`: collect references by walking definition + document (arrays,
    maps, refs, the three reference kinds and mixed `to`; paths as JSON Pointers with escaping); resolved document
    replaces exactly the references; fingerprint ignores the base and key order. `apps.content-versions.service.feature`
    (pure): live/served selection, mirror source, the public-document choice of contract §6.6 for each row of its table.
    `apps.api.feature`: create/patch with `data` and no `schemaRevision` → a content version for the active revision;
    with `schemaRevision: 2` (saved, not active) → a version for 2 validated against 2's schema, the public URL still
    serves revision 1's version with `X-Content-Schema-Version: 2.1.0`, the version for 1 untouched; two saves for the
    same revision → the newest is served; `schemaRevision: 9` → 422 `SCHEMA_REVISION_UNKNOWN`; rename only → no new
    version (A18); `schemaRevision` without `data` or a language change → 400; a language change without `data` → a new
    version for the target from its live version, references re-checked in the new language (422 when wrong), 409
    `CONTENT_VERSION_MISSING` when the content has no live version for the target; free text in a reference field → 422
    `CONTENT_INVALID`; unknown id → `REFERENCE_NOT_FOUND` at its path (also a grapheme id given as `type: "sound"`);
    another language's grapheme, word or sound → `REFERENCE_WRONG_LANGUAGE`; a `type` not in the field's `to` → 422
    (Ajv). **Public endpoint (contract §6.6)**: a served version without references → its `data`; with references → its
    snapshot (contract §6); fingerprints changed → its last snapshot; a content with versions but none for the active
    revision → 409 `CONTENT_VERSION_MISSING` with `Access-Control-Allow-Origin: *` and `Cache-Control: no-store`; an
    unversioned content (seeded) without references → its stored `data`, no header; an unversioned content whose `data`
    holds references at the active version's reference fields → 409 `CONTENT_NOT_RESOLVED`; every resolved document of
    the suite validates against its version's public schema (one per reference kind, using the seeded phonics); no
    public response in the suite contains a `{ type, id }` reference (a step scans every public body, SC-010).
    **Header**: a 200 from origin `http://localhost:5720` carries `X-Content-Schema-Version` (the served version's) and
    `Access-Control-Expose-Headers` lists it (preflight and simple request); an unversioned content has none.
  - **Add / change**: `src/features/apps/apps.references.ts`, `apps.content-versions.ts`; `apps.service.ts` (ports
    `projectReferences`), `apps.routes.ts` (header), `apps.validation.ts` (`schemaRevision`, `basedOnVersionId`),
    `src/app.ts` (wire the phonics port), `src/shared/http/cors.ts` (add `X-Content-Schema-Version` to
    `Access-Control-Expose-Headers`; required, not optional), `src/shared/http/errors.ts` (409 `CONTENT_NOT_RESOLVED`,
    409 `CONTENT_VERSION_MISSING`, 422 `SCHEMA_REVISION_UNKNOWN`, 422 `CONTENT_VERSION_UNKNOWN`), `docs/openapi.yaml`.

- [X] T015 [US4] [US9] Content-version endpoints, content shapes and prepare (copy, then validate).
  - **Red first**: `apps.api.feature`: list and detail carry `schemaVersion`/`schemaRevision` of the served version,
    `versions` (one per revision, ascending, with `active`, `schemaOutdated`), `schemaOutdated` (no live version for
    the **active** revision; unversioned included), `previousReleaseEdit`, `publicStatus` for each §6.6 case;
    `GET …/contents/:contentId` shows the served version, else the newest live one, else the stored document with
    `version: null`; `?schemaRevision=2` shows 2's live version, 404 when none, 400 for `0`/`x`;
    `GET …/contents/:contentId/versions` newest first with `live`/`served`/`source`/`basedOnVersionId`/
    `schemaOutdated`; `…/versions/:versionId` with `data` (404 unknown, 404 a version of another content);
    `POST …/versions/prepare` `{ schemaRevision: 2 }` → 200 with a verbatim copy of the served version's `data`,
    `basedOnVersionId` = its id, `ok: false` and the issues of the FTM 2.1.0 → 3.0.0 change (every `StoneText` and
    `PromptAudio` path); with `fromVersionId` of a superseded version → its copy; for an unversioned content →
    `basedOnVersionId: null`; nothing stored (version count unchanged); 422 `SCHEMA_REVISION_UNKNOWN`,
    `CONTENT_VERSION_UNKNOWN`; contributor 403; then `PATCH` `{ schemaRevision: 2, data: <fixed>, basedOnVersionId }` →
    200 and the new version records `basedOnVersionId` (422 `CONTENT_VERSION_UNKNOWN` for another content's version).
  - **Add / change**: `apps.service.ts`, `apps.routes.ts`, `apps.validation.ts`, `apps.types.ts`, `docs/openapi.yaml`
    (3 operations; schemas `AppContentSummary`, `AppContent`, `LiveContentVersion`, `ContentVersionSummary`,
    `ContentVersion`, `PreparedContentVersion`).

## Phase 5: Activation (US8)

- [X] T016 [US8] Activation and readiness in the repository.
  - **Red first**: `apps.repository.feature` (mock and Postgres): `readiness(appId, schemaId)` lists every content
    without a live version for the target (`missing-version`, unversioned included) and every content with a
    previous-release edit (`previous-release-edit`), by name, language, id; `activateSchemaVersion` → `already-active`
    writes nothing; `blocked` with the full list writes nothing; otherwise sets the active pointer, `apps.schema` /
    `schemaVersion` / `updatedAt` from the target, rewrites every content's mirror (`data`, `schemaVersion`) from its
    live version for the target with `syncedAt = updatedAt` and `updatedAt` unchanged, inserts the activation with
    `previousSchemaId`, and inserts or changes **no** content version (row counts and every version row equal before and
    after); switching back to the previous version restores every mirror byte for byte; a content created for another
    revision between readiness and activation makes the activation `blocked` (re-checked in the transaction); an app
    with no contents activates; `not-found` for an unknown app or version of another app.
  - **Add / change**: `apps.repository.ts`, `.mock.ts`, `.postgres.ts` (one transaction, app row `FOR UPDATE`).

- [X] T017 [US8] Activation endpoints; the public URL switches with the active version (SC-011, SC-012).
  - **Red first**: `apps.api.feature`: `POST …/schema/versions/2/activate` with the starter missing a version for 2 →
    409 `ACTIVATION_BLOCKED` with `details.blocking` = exactly the missing contents, nothing changes (public document,
    header, `GET …/schema`); `GET …/versions/2/readiness` → the same list, `ready: false`; after the starter gets a
    version for 2 → readiness `ready: true`, activate → 200 `active: true`; `GET …/schema` is 2; `GET /api/apps/:id`
    has `schemaRevision: 2`, `schema` = 2's compiled; the public document and `X-Content-Schema-Version` are revision
    2's for every content; `GET …/schema/activations` lists it with `previousRevision: 1`, `activatedBy` the admin;
    activate 2 again → 200, no new activation; activate 1 → every public document and header equal the ones before the
    first activation (byte for byte) and `GET …/contents/:id/versions` is unchanged by both activations (SC-011);
    editor and contributor → 403; 404 unknown revision; 400 malformed; saving revision 3 changes no public document
    (SC-012); a content created with `schemaRevision: 1` while 2 is active → public 409 `CONTENT_VERSION_MISSING`,
    blocks activating 2 again (it has no version for 2).
  - **Add / change**: `apps.service.ts` (or `apps.schema-versions.service.ts`), `apps.routes.ts`, `apps.types.ts`,
    `src/shared/http/errors.ts` (409 `ACTIVATION_BLOCKED`), `docs/openapi.yaml` (3 operations; schemas
    `ActivationReadiness`, `BlockingContent`, `SchemaActivation`).

## Phase 6: Legacy, previous release, flags, guards (US2, US5, US6, US7)

- [X] T018 [US7] [US2] Deprecated paths through import + versions; start-up sync (legacy import + activation,
  re-import without activation, adoption, sweep); adoption before writes (legacy mode confirmed, Q5).
  - **Red first**: `apps.api.feature`: `POST /api/apps` `{name,url,schema}` → revision 1 `import-upload`, active,
    `Deprecation`/`Link` headers; `{name,url}` → fetch + revision 1 `import-app-url`, active (superseded by T023: no fetch, an app without a schema); a schema that imports
    with errors → 422 `SCHEMA_DEFINITION_INVALID`; `PATCH` with `schema` → a new version on the latest revision,
    **not active** (`GET …/schema` unchanged), headers (409 `SCHEMA_VERSION_TAKEN` / `SCHEMA_VERSION_NOT_GREATER` when
    the imported version string breaks the rules); `POST …/schema/reload` → new version `import-app-url`, not active,
    headers; an unchanged schema → 200 no-op.
    `apps.startup.service.feature` (or `apps.service.feature`): `startUpSync` on an app without a version imports it
    (provenance `legacy`, by `system`) and activates it (activation by `system`); adopts each content whose
    `schemaVersion` matches (a content version `source: adopted`, `createdBy` = its `updatedBy`, references resolved with
    `PUBLIC_API_BASE`, unresolved when it is unset); leaves non-matching contents unversioned; is idempotent (a second
    run inserts nothing); an app whose `apps.schema` differs from its active version's compiled schema (written by the
    previous release) with a greater version string → a new version, **not** activated, `apps.schema` restored to the
    active one's, and the contents the previous release saved with that string adopted for the new version; an app
    whose schema fails (an import error, or a taken / not-greater version string) → `needs-import` with
    `schemaProblems`, `apps.schema` left as written, the others continue; a content edited by the previous release
    (seeded `updatedAt` ≠ `syncedAt`) → adopted for the version its string names, `previousReleaseEdit` false after;
    one whose string names no version stays flagged; orphans swept; start-up never fails. API: a `PATCH` with `data` on
    a content with a previous-release edit first adopts it (its version listed before the editor's); content saves of a
    `needs-import` app without versions validate against `apps.schema` and store no version.
  - **Add / change**: `apps.service.ts` (or `apps.startup.ts`), `apps.routes.ts` (headers), `index.ts` (`startUpSync`
    exported), `src/app.ts` (`startCms` calls it with the phonics port and `PUBLIC_API_BASE`), `docs/openapi.yaml`
    (`deprecated: true` on the reload operation and on the `schema` request properties).

- [X] T019 [US5] Outdated flags per content version and re-resolve (per content; no bulk action, Q3).
  - **Red first**: `apps.api.feature`: the served version and each `versions[]` entry carry `referencesOutdated`; the
    detail (and `…/versions/:versionId` for a live version) carries `outdatedReferences` with `changed` (phoneme relabel,
    sound audio removed, word segments changed, grapheme text changed — which also flags references to its sounds —, a
    referenced sound's audio deleted, a grapheme image deleted), `missing` (target deleted behind the guard, seeded),
    `wrong-language` (the content's language changed while another live version kept the old language's references),
    `snapshot-stale` (an adopted version with references and no snapshot; the served version of a content with a
    pending previous-release edit); superseded versions report `referencesOutdated: false` and no list; a
    `PUBLIC_API_BASE` change flags nothing; the public document is unchanged in each case.
    `POST …/contents/:contentId/resolve` `{}` (editor; 403 contributor; 404) → a new content version for the active
    revision (`source: re-resolve`, `basedOnVersionId` = the re-resolved one, same `data`), flag cleared,
    `updatedAt`/`updatedBy` set; `{ schemaRevision: 2 }` with 2 not active → re-resolves 2's live version, the public
    document unchanged; 409 `CONTENT_VERSION_MISSING` when the content has no live version for the target; 422
    `SCHEMA_REVISION_UNKNOWN`; 422 `CONTENT_INVALID` when a target is now missing; a content with a pending
    previous-release edit → adopted instead (`source: adopted`); re-resolving a `CONTENT_NOT_RESOLVED` content makes the
    public endpoint answer 200 with the snapshot.
  - **Add / change**: `apps.references.ts` (staleness per language pass, live versions only), `apps.service.ts`,
    `apps.routes.ts`, `apps.types.ts`, `docs/openapi.yaml`.

- [X] T020 [US6] Delete guards and usages over live content versions (audio and image deletes stay allowed, Q2).
  - **Red first**: `phonics.api.feature`: deleting a referenced grapheme, a grapheme whose sound is referenced, a
    referenced sound, a sound of a referenced grapheme, or a referenced word → 409 `REFERENCED` with `contentCount`
    (distinct contents), nothing deleted — also when the only reference is in a live version of a **non-active** schema
    version; after every live version that used it drops the reference → 204, even though a superseded version still
    holds it; `GET /api/graphemes/:id/usages` (grapheme and its sounds' references),
    `/api/graphemes/:id/sounds/:soundId/usages` (the sound and its grapheme; 404 for a sound of another grapheme) and
    `/api/words/:id/usages` → one usage per live content version with `contentVersionId`, `schemaRevision`,
    `schemaVersion`, `active` (contract §8.5), `[]` when unused, 404 unknown, 400 malformed; deleting a referenced
    sound's or word's audio and a referenced grapheme's image is allowed (A9).
    `phonics.service.feature`: the guard runs before the repository delete.
  - **Add / change**: `phonics.service.ts` / `phonics.media.ts` (ports `countReferences(targets)`, `usagesOf(targets)`),
    `phonics.routes.ts`, `src/shared/http/errors.ts` (`ReferencedError`, 409 `REFERENCED`), `src/app.ts` (wire the
    apps ports into phonics), `docs/openapi.yaml`.

## Phase 7: Polish

- [X] T021 Documentation and the quickstart walk-through.
  - **Change**: README (schema builder, activation, content versions, deprecations), `docs/` pages that describe app
    schemas (any FTM app URL or game origin in them is `http://localhost:5720/`; 8080 and 4200 are not used; completed
    specs 010/011 keep their historical text), a pointer from
    `specs/011-public-phonics-audio/contracts/app-management-contract.md` to the v5 contract; run every step of
    `quickstart.md` against `npm run dev` (port 5713) and the Postgres stack and record the result in the commit body.
  - **SC-006 check**: run the previous release (the merged 016 head, `DATA_SOURCE=postgres`) against a database migrated
    to 0014 and used by this release (two schema versions with 2 active, content versions, references, a resolved
    content): list/get apps and contents (it sees revision 2's compiled schema and each content's served document),
    edit a content, create a content, `PATCH` a schema with a greater `x-schema-version`; then start this release again
    and confirm the edited content was adopted as a content version, the created one adopted, the patched schema
    imported as a new **inactive** version with `apps.schema` back on revision 2's (research R15, R16, R21); repeat with an
    unchanged version string and confirm the app shows `needs-import` and start-up succeeds. Record the result in the
    commit body.

## Phase 8: Follow-ups (decided after T021)

- [X] T022 [US7] The previous release can compile `apps.schema` while a version with reference fields is active (SC-006).
  - **Found by T021's SC-006 check**: the previous release's strict Ajv does not register `x-cms-ref`, so with a 3.0.0
    version (reference fields) active its content writes answered 500 and its schema PATCH 400. Decision (coordinator):
    `apps.schema` stores the mirror, the active version's compiled authoring schema without `x-cms-ref`; API responses
    keep serving the full compiled schema. FR-017 (spec, plan, data-model, research) amended.
  - **Red first**: `apps.repository.feature`: a first version and an activation store the mirror (no `x-cms-ref`, a
    property named `x-cms-ref` kept, everything else equal). `apps.mirror.api.feature`: with 3.0.0 active the mirror has
    no `x-cms-ref` and judges valid and invalid reference objects exactly as the compiled schema; `GET /api/apps/:id`
    serves the compiled schema with `x-cms-ref`; the previous release's write of a content (validated against the
    mirror with its keywords) and of its schema back at 3.1.0 are adopted and imported at the next start.
  - **Add / change**: `apps.mirror.ts` (`mirrorSchemaOf`), both repositories (first version, activation), fixtures, the
    service (`App.schema` from the active version), `schemaDiffers` (mirror or full compiled), the start-up sync
    (restores the mirror; rewrites a full compiled schema stored by an earlier build). Re-run of SC-006 recorded in the
    commit body.

- [X] T023 [US7] Creating an app with `{ name, url }` registers it without a schema (no fetch): confirmed; the contract
  and the spec match the code.
  - **Decision (coordinator)**: intended. Contract v5 → v5.1: §0 (changes 16–19), §1, §7.1 (`SCHEMA_MISSING`), §7.2
    (`IMPORT_FAILED` / `SCHEMA_DEFINITION_INVALID` from the deprecated paths), §8.1a (one blocking entry per content,
    `missing-version` first), §8.2 (create without a schema; deprecation wording), §8.3.4 (adopted references recorded
    with an empty fingerprint when unresolvable), §9 (order of outdated reasons), §10 (what cl-cms-app offers). Spec US7
    and FR-015, research R14, the T018 text updated. Documentation only: no code change.

- [X] T024 [US1] QA coverage gaps: FR-018 title and description limits; an app and its first version stored atomically.
  - **Red first**: `apps.definition.service.feature`: a title over 200 characters and a description over 2,000 are shape
    errors at their paths (field node, root, named definition); 200 and 2,000 are accepted (these passed at once: no
    bug). `apps.repository.feature` (mock and Postgres): an app inserted with its first version has it active with its
    activation; a first version that cannot be stored (its id taken) stores neither the app nor the version; a taken
    name stores no version.
  - **Change**: `AppsRepository.insertApp(row, first?)` inserts the app and its first version in one transaction
    (Postgres: `writeSchemaVersion` shared with `insertSchemaVersion`; mock: one tick); `createApp` (definition or
    deprecated schema) uses it, so a new app can no longer be left without the version it was created with.

