---
description: "Tasks for spec 119, read the schema from an uploaded game (API)"
---

# Tasks: Read the schema from an uploaded game (API)

**Issue**: [#119](https://github.com/curiouslearning/cl-cms-express-api/issues/119)

**Input**: [spec.md](spec.md), [plan.md](plan.md), [research.md](research.md), [data-model.md](data-model.md),
[contracts/schema-proposals.md](contracts/schema-proposals.md), [quickstart.md](quickstart.md)

**Prerequisites**: branch `119-schema-from-upload` from `origin/develop` (`f18990d`), worktree
`wt/api-119-schema-from-upload`.

**Tests**: MANDATORY (constitution Principle III). Each task writes its scenarios first and sees them fail (red). Each
rule is tested once, at the lowest layer: the reader's refusals in its service feature, the proposal rules in the
service feature, the HTTP shape and wiring in API scenarios.

## Commits (constitution Principle VIII)

- One task = one commit: its code, its tests and its `[X]` here.
- Subject `<type>(119-schema-from-upload): <TaskID> <summary>`; body `Spec: specs/119-schema-from-upload/tasks.md#<TaskID>`
  and `Gates (fast mode): <what was run>`.
- Fast mode: typecheck, lint and the touched folders' tests (Jest at two workers) per commit; a documents-only commit
  runs lint and `env-docs`, `developer-spec.service`, `architecture`; an `openapi.yaml` change also runs the contract
  test. The branch changes `drizzle/`, so `npm run test:db` runs once at the end.

---

## Phase 1: Spec

- [X] T000 Spec artifacts in `specs/119-schema-from-upload/`, one `docs(119-schema-from-upload)` commit.

## Phase 2: Foundation

- [X] T001 [US2] The strict reader. Write `src/features/apps/__tests__/apps.package.service.feature` (+ steps) with
  real ZIPs (`test/support/zip-fixtures.ts`): no file → undefined; at the root and one folder down → the object; deeper
  → undefined; the shallowest wins; two at the shallowest depth → refused (ambiguous); declared over 5 MB → refused
  before reading (a fake reader proves no stream was opened); a stream longer than declared → refused; encrypted and
  symlink entries → refused; a leading BOM is dropped; invalid UTF-8, invalid JSON, a non-object root, U+0000 in a value
  and in a key → refused with the reason. See them fail. Then `src/features/apps/apps.package.ts`
  (`readSchemaFile(zipPath, open?)`, `SchemaFileError`, `SCHEMA_FILE`, `MAX_SCHEMA_FILE_BYTES`).
- [X] T002 [US1] The proposals store. Write `apps.proposals.repository.feature` with its contract and the mock and
  Postgres steps: put, find, replace, remove (true/false), copies returned. See them fail. Then
  `appSchemaProposalsTable` in `apps.schema.ts`, the repository interface, mock and Postgres implementations, exports,
  `src/shared/db/schema.ts`, `src/shared/data/repositories.ts` (`schemaProposals`), the content copy's `LEFT_BEHIND`,
  `npm run db:generate -- --name app-schema-proposals` and its down `drizzle/down/0040_app-schema-proposals.sql`.

## Phase 3: Proposals (US1, US3)

- [X] T003 [US1][US2] The proposals service. Write `apps.proposals.service.feature` (+ steps) with fakes: `openPackage`
  for an engine reads the file once before returning the save step; no file → `none`; a reader refusal or an import
  refusal → `invalid` with the message; at the save step, no linked app → `unlinked`; check errors → `invalid` (first
  error); equal to the latest version → `unchanged` with the revision and nothing stored; otherwise stored with the
  item id, engine, uploader and time, replacing an earlier one → `proposed`; a store failure → `error`; `get` answers the
  import result with provenance and a live `versionSuggestion`, 404 for an unknown app or no proposal; `dismiss` 404
  when none. See them fail. Then `apps.proposals.service.ts` and `SchemaProposal` in `apps.types.ts`.
- [X] T004 [US1][US3] Routes. Write `apps.proposals.api.feature` (+ steps): an app's proposal is read by any signed-in
  role (seeded through the module), 404 without one, 400 malformed id; only an admin dismisses (403 editor), 204 then
  404; deleting an app deletes its proposal. See them fail. Then the two routes in `apps.routes.ts`, the module's
  `proposals` dep and `openPackage` export (`index.ts`), app deletion removing the proposal, the wiring in `src/app.ts`
  and both operations in `docs/openapi.yaml` (contract test).

## Phase 4: The upload (US1, US2)

- [X] T005 [US1][US2] The upload reads the schema. Scenarios first: in `content-items.package.service.feature` the schema
  file is read while the upload is still in its temporary file and the answer carries the notice, with the item's id;
  a language pack's answer has `schema: null`; in `content-items.uploads.api.feature` an engine ZIP with a schema for a
  linked engine answers `proposed` and the proposal is readable, the same schema again with the saved version answers
  `unchanged`, an unlinked engine `unlinked`, a bad file `invalid` with 201, a language pack `schema: null`. See them
  fail. Then `readSchema` and `PackageUpload.itemId` in `content-items.uploads.ts`, `SchemaNotice` and
  `UploadResult.schema` in `content-items.types.ts`, the module dep, the wiring in `src/app.ts` (a refused file logged
  as the requirements file is) and `UploadResult` in `docs/openapi.yaml`.
- [X] T006 The game developer spec: section 9.1 says an engine ZIP may carry `content-schema.json` (root or one folder
  down, 5 MB, a proposal an admin saves); version 2.4 and its test line.

## Phase 5: Living documents

- [X] T007 `docs/specs/PRD.md`: R-23 and R-18 (body), fragment `docs/specs/changes/119-prd.md`.
- [X] T008 `docs/specs/DEVSPEC.md`: sections 8.2 (table), 16.2 (schema file), 19.1 and 19.3 (routes, rules), 33.1 (left
  behind), fragment `119-devspec.md`.
- [X] T009 `docs/specs/TESTSPEC.md`: the new feature files' rows and the changed ones, fragment `119-testspec.md`.
- [X] T010 Fix T002: the migration scenarios know head `0040_app-schema-proposals` (`rollback.db.feature`,
  `scripts.db.feature`, 41 migrations, 43 tracking rows) and a new rollback scenario proves the down's table guard;
  `docs/migrations.md`, DEVSPEC section 33 (41 migrations) and TESTSPEC section 34 follow.
- [X] T011 Fix T010: the DEVSPEC fragment names section 33's migration count.

## Phase 6: Review findings (APPROVE WITH NITS: two medium, six low)

- [X] T012 Fix T003 (review, medium): the `error` outcome answers the fixed message "the proposal could not be
  stored" instead of the exception's text; the failure is logged with the engine and the upload's id, as `errorFields`
  gives it (no values, Git Issue #149). The service's and the module's `logger`, wired in `src/app.ts`; DEVSPEC 19.3
  and its fragment.
- [X] T013 Fix T004 (review, medium): dismissing names the proposal the admin opened,
  `DELETE …/schema/proposal?contentItemId=<uuid>` (required, Zod; 400 without it). When a newer upload has replaced it,
  nothing is deleted and the answer is 409 `SCHEMA_PROPOSAL_REPLACED` (`details.contentItemId`, the stored one's): the
  repository's `remove(appId, contentItemId?)` removes only the named upload's proposal, in one step (contract on the
  mock and Postgres). Scenarios in the repository, service and API features; `docs/openapi.yaml` (parameter, 400, 409,
  the code); DEVSPEC 19.1 and 19.3, TESTSPEC fragment.
- [X] T014 Fix T003 (review, low): `get` ignores a stale proposal, one whose engine is no longer the app's (re-linked
  or unlinked), answering 404 as no proposal rather than serving it. A service scenario; DEVSPEC 19.1 and
  19.3, `docs/openapi.yaml` (the read's description), fragments. The API scenario that reads a proposal links the app to its
  engine first.
- [X] T015 Fix T005 (review, low): `content-items.uploads.api.feature` keeps one wiring scenario (an engine ZIP's
  schema becomes the linked app's proposal, readable over HTTP); the 2 scenarios that repeated the `unchanged`,
  `unlinked`, `invalid`, `none` and language-pack outcomes, proved in `apps.proposals.service.feature`,
  `apps.package.service.feature` and `content-items.package.service.feature`, are removed with the
  `@engine-with-broken-schema` fixture. TESTSPEC fragment (2 removed).

## Dependencies and parallel work

No task runs in parallel (one agent, shared files). T001 → T002 → T003 → T004 → T005 → T006 → T007 → T008 → T009 → T010 → T011 → T012 → T013 → T014 → T015.

## Implementation strategy

MVP: T001 to T005 (an upload proposes, an admin reads and dismisses). Then documents.
