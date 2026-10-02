---

description: "Task list for 003-content-uploads-assets"
---

# Tasks: Content uploads and assets

**Input**: `specs/003-content-uploads-assets/` (spec, plan, research, data-model, quickstart, contracts) and
`docs/openapi.yaml` (`x-planned-paths`).

**Tests**: MANDATORY (Principle III). Every task carries its Gherkin scenarios. They are seen to fail inside the task
and committed green.

## Commits (Principle VIII)

- One task = exactly one commit (code + tests + `[X]`).
- typecheck, lint and test (coverage ≥ 80%) pass at every commit.
- Subject: `<type>(<feature>): <TaskID> <summary>`. Body: `Spec: specs/003-content-uploads-assets/tasks.md#<TaskID>`.
- A task that mounts a route moves that operation from `x-planned-paths` into `paths` in `docs/openapi.yaml`, so the
  contract test stays green.

---

## Phase 1: Foundational

- [X] T001 [P] Add `src/shared/storage/object-store.ts`: the `ObjectStore` port, `createMemoryObjectStore(seed)` and
  `createLocalObjectStore(dir, seed)` (content type in a sidecar, seed written once when missing, key validation).
  Service scenarios in `src/shared/storage/__tests__/object-store.service.feature` + `.steps.ts` (both
  implementations, the local one in a scratch dir under `os.tmpdir()`):
  - "Stored bytes come back with their content type"
  - "A temporary file is moved into the store"
  - "Deleting is idempotent"
  - "Keys that could escape the store are refused"
  - "Seed objects are written once"

  (FR-010; R3)
- [X] T002 [P] Add the `busboy` + `fflate` dependencies and `@types/busboy`. Add `src/shared/http/multipart.ts`
  (`parseMultipart(req, limits)` → `{ fields, files }`, streaming files to temp files; 413/415/400 mapping;
  `cleanup()`). Service scenarios in `src/shared/http/__tests__/multipart.service.feature` + `.steps.ts` against a tiny
  Express app:
  - "Fields and files are parsed and files land on disk"
  - "A file over its limit is refused with 413 and leaves no temporary file"
  - "A non-multipart body is refused with 415"
  - "Temporary files are removed after the handler"

  (FR-002; R1)
- [X] T003 Content items gain `storageKey`/`iconStorageKey` (with `hasIcon` derived) in
  `content-items.repository.ts`, the mock, the fixtures and the service. Add `content-items.blobs.ts`: deterministic
  ZIPs for every seeded item and a PNG icon for every lang item (R9). Register `objects` in
  `src/shared/data/repositories.ts`, seeded with the blobs. Add `OBJECT_STORE_DIR` to `src/config/env.ts` (default
  `data/objects`) and wire `createLocalObjectStore` in `src/server.ts`. Superseded clean-up deletes the removed
  versions' objects (via an `objects` dep). Scenarios:
  - `content-items.service.feature`: "Every seeded item has a ZIP and every seeded language pack an icon";
  - `content-items.api.feature`: "Removing superseded versions also removes their stored files".

  (FR-011, FR-017)

---

## Phase 2: User Story 4 (part) - icons (P2, needed by the inventory)

- [X] T004 [US4] `GET /api/content-items/:id/icon` in `content-items.routes.ts` (signed in; `image/png`;
  `Cache-Control: private, max-age=300`; 404 without an icon). Move the operation into `paths`. Scenarios in
  `content-items.api.feature`:
  - "A language pack's icon is served as PNG"
  - "Items without an icon answer 404"
  - "Icons need a signed-in caller"

  (FR-012)

---

## Phase 3: User Story 1 - language pack uploads (P1) 🎯 MVP

- [X] T005 [US1] Add the upload service `content-items.uploads.ts` and `POST /api/content-items` (multipart, every
  signed-in role) for `kind=lang`:
  - known language, initialized engine, and the book rule;
  - ZIP and PNG magic-byte checks, and the icon limit of 2 MB;
  - the version is the next version; the item is `development`;
  - `uploadedBy`;
  - blobs go through `ObjectStore.putFile`;
  - `onContentChange('language pack uploaded')`.

  Repository: `insert` and `nextVersion`. Ports from engines and languages are wired in `src/app.ts`. Move the
  operation into `paths` (documenting only `kind=lang` behaviour until T006/T007). API scenarios in
  `src/features/content-items/__tests__/content-items.uploads.api.feature` + `.steps.ts`, through a new shared step
  in `test/support/api-steps.ts` (`I upload to "…" with:` + a field/value table, where `@name` attaches a named
  fixture blob): US1 scenarios 1, 2, 5, 6, 7, plus:
  - "Not a ZIP is refused"
  - "An icon that is not a PNG is refused"
  - "A non-multipart upload is refused with 415"
  - "An upload over 200 MB is refused with 413" (with the limit injected low, e.g. 1 kB, through the module deps)
  - "A rejected upload stores nothing"

  (FR-001–FR-003, FR-004, FR-006, FR-008)
- [X] T006 [US1] Add auto-add to the uploader's manifest. Add `addDevelopmentEntry(manifestId, tile)` to manifests
  (no `onChange`; it skips duplicates and language manifests of another language), and a users port for the uploader's
  `autoAddManifest`. The protected target relies on reconciliation. `autoAddedTo` goes in the response. Scenarios in
  `content-items.uploads.api.feature`:
  - "The tile is added to the uploader's auto-add manifest" (contributor → the pilot manifest), US1-3
  - "An uploader auto-adding to all-development sees the tile there", US1-4
  - "A language manifest of another language is left alone"
  - "An uploader without an auto-add manifest gets none"
  - "Uploading twice does not add the tile twice"

  (FR-007; R6)

---

## Phase 4: User Story 2 - engine and book uploads (P1)

- [X] T007 [US2] Add `kind=engine` and `kind=core` to the upload service. Add `upsertEngine`, `upsertCore` and
  `findCore` to the engines repository and mock (`src/features/engines/engines.repository*.ts`). Settings parsing:
  `hasCoreLevel` `'true'`/`'false'`, orientation, `userType`; default values on creation. Contributor 403 rules.
  Scenarios in `content-items.uploads.api.feature`: US2 scenarios 1–7, plus "A reserved slug becomes initialized after
  its first engine upload" (via `GET /api/engine-slugs/{slug}`). (FR-004, FR-005; R5)

---

## Phase 5: User Story 3 - retries and limits (P1)

- [X] T008 [US3] Add idempotency. Add `content-items.claims.repository.ts` + `.mock.ts` (stale takeover after 15 min,
  with an injected clock). The route claims `Idempotency-Key` before parsing, then completes or releases it. Failures
  delete the blobs stored by that attempt. Header validation. Scenarios in `content-items.uploads.api.feature`: US3
  scenarios 1–4, plus "A malformed Idempotency-Key is a validation error". Service scenario in
  `content-items.service.feature`: "An abandoned claim can be taken over after 15 minutes". (FR-009; R4)

---

## Phase 6: User Story 4 - preview (P2)

- [X] T009 [US4] Add the `src/features/previews/` feature:
  - repository + mock (tokens, TTL 30 min, injected clock and token generator);
  - `previews.service.ts` (`create(itemId, channel)`, which resolves the ZIP set from content-items, engines and
    languages through ports, the entry query from the URL template, the title and the orientation);
  - `POST /api/content-items/:id/previews`, mounted in the content-items router through a previews port.

  Move the operation into `paths`. Scenarios:
  - API, `content-items.api.feature`: US4 scenarios 2 and 5, plus "Production previews use production tiers";
  - service, `src/features/previews/__tests__/previews.service.feature`: "Tokens expire after 30 minutes", "The
    entry query comes from the engine's URL template".

  (FR-013)
- [X] T010 [US4] Add preview serving: `src/features/previews/previews.extract.ts` (fflate with limits, last ZIP wins,
  traversal guard, shallowest `index.html`, LRU cache), `previews.html.ts` (`rewriteHtmlRootPaths` and the webpack
  `publicPath` patch, ported), the MIME table, and `previews.routes.ts`. That router uses `Router({ strict: true })`
  and serves:
  - `GET /api/previews/:token` → 302;
  - `GET /:token/` → entry;
  - `GET /:token/*path` → asset.

  Responses get the sandbox CSP/headers from R7 (overriding the global CSP). The router is mounted `public`. Move the
  three operations into `paths`. Teach the contract test `*path` ↔ `{path}`. Scenarios in
  `src/features/previews/__tests__/previews.api.feature` + `.steps.ts`:
  - US4 scenarios 3, 4, 6
  - "Preview pages run in a sandbox without the session"
  - "Book and language files override the engine's"
  - "A package without index.html cannot be previewed"
  - "An oversized package is refused"

  (FR-014, FR-015, FR-016)

---

## Phase 7: User Story 5 + polish

- [X] T011 [US5] Add the seed walk-through scenarios in `src/features/previews/__tests__/previews.api.feature`: "Every
  seeded language pack can be previewed on its channel" (US5-2), and "Each test account signs in with its role"
  (US5-3, in `session.api.feature`). Fix any fixture gaps they reveal. Document the test accounts and
  `OBJECT_STORE_DIR` in `README.md`. (FR-017, SC-004)
  *Done:* this was a verification task. "Every seeded language pack can be previewed" (8 examples) passed on the
  first run, so there were no fixture gaps. US5-3 is already covered by the session outline "The signed-in user sees
  their own permissions" (one row per role), so no duplicate was added. The README documents the test accounts and
  `OBJECT_STORE_DIR`.
- [X] T012 Remove the now-empty `x-planned-paths` from `docs/openapi.yaml`, run the 003 `quickstart.md` against
  `npm run build && npm start` (`NODE_ENV=development`, a scratch `OBJECT_STORE_DIR`), and fix doc drift in
  `quickstart.md` and the mapping table. (SC-001, SC-006)

---

## Dependencies & Execution Order

- T001 and T002 are independent. T003 depends on T001.
- T004 depends on T003. T005 depends on T001, T002 and T003. T006 depends on T005. T007 depends on T005. T008 depends
  on T005.
- T009 depends on T003. T010 depends on T009.
- T011 depends on T010 and T007. T012 depends on all.

Serial order: T001, T002, T003, T004, T005, T006, T007, T008, T009, T010, T011, T012.

## Analysis notes (speckit-analyze, 2026-10-02)

- Every FR-001–FR-017 and SC-001–SC-006 maps to at least one task.
- ~~Two edge cases have no dedicated scenario, and the risk is accepted.~~ *Corrected after QA (2026-10-02):* the
  claim that `multipart.ts` cleanup ran on `close`/`error` was false. On a client disconnect the parser waited
  forever for its writes, leaking the temporary file and the Idempotency-Key claim. Fixed and covered by T014.
  Parallel uploads to one tile are covered by T019.

## Implementation Strategy

Storage first (T001–T003), then language uploads as the MVP (T005–T006), then engine/book uploads, idempotency,
preview, and the seed walk-through. One agent works in this tree.

---

## Fixes found during implementation (D5: each fix is a new task with its own commit)

- [X] T013 Complete T012. Its commit (`0431a4a`) holds only the `docs/openapi.yaml` change: the edit script for
  `quickstart.md` failed on a mismatched anchor before writing, so the quickstart still used `zip` and `/tmp`, and
  T012 was not marked `[X]`. This commit applies the quickstart fix (it uses the seeded ZIPs and icons), records
  the built-server check, and marks T012.

## Fixes from the QA pass (2026-10-02)

- [X] T014 (QA D1, major) An interrupted upload leaked its temporary file, its file handle and its Idempotency-Key
  claim. `parseMultipart` waited on `Promise.allSettled(writes)`, which never settled once the client disconnected.
  On `req` aborted/close before completion, the busboy file streams, the write streams and the parser are now
  destroyed, so the writes settle, the temporary files are deleted and the route releases the claim. Scenario
  "An interrupted upload leaves no temporary file and releases its key" (a raw socket that disconnects mid-body,
  followed by a successful retry with the same key). Upload limits gain an optional `tempRoot`.
- [X] T015 (QA D3) Idempotency claims were global, so one user's key could replay another user's item. Claims are
  now scoped per uploader (`email` + NUL + key; NUL cannot appear in either). Scenario "An idempotency key belongs
  to its uploader". The in-progress step seeds the scoped claim.
- [X] T016 (QA D4) Two idempotency races.
  1. The route released a claim with `void abandon()` after a malformed body, so an immediate retry could still see
     "in progress". It now awaits the release before answering. Scenario "A malformed upload body releases its key
     before the response"; with the synchronous mock this passes either way, so the fix is structural.
  2. A stale-claim takeover (after 15 minutes) let the original request still insert, creating a duplicate version.
     A fence (`claims.holds`) now runs before the version is allocated, before the first blob write and before the
     insert, and `complete` resolves false unless the owner still holds the claim. Service scenario "An upload whose
     claim was taken over is fenced off": it was seen failing first, and the second upload gets version 3 with no
     gap.
- [X] T017 (QA, POC parity) Add the preview console bridge. The entry HTML gets an inline script, injected right
  after `<head>` (or first when there is no head), that forwards `console.*`, `error` and `unhandledrejection`, plus
  the `[CR-load]` boot milestones, to `parent.postMessage({ type: 'cr-preview-log', level, msg }, '*')`, the shape
  of POC `lib/htmlPatch.ts`.
  - The CSP is unchanged and still has no `allow-same-origin`. Inline scripts were already allowed because games
    need them, and adding a nonce or hash would make browsers ignore `'unsafe-inline'` and break inline game code.
  - Documented on `getPreviewEntry` in `docs/openapi.yaml`.
  - Scenarios: "The entry page forwards the game's console to the CMS", plus an injection-position outline.
- [X] T018 (QA D6) Document the 409 that `GET /api/previews/{token}/{path}` returns when the package can no longer
  be assembled (a missing stored ZIP, too large, or no index.html). Scenario "An asset of a preview whose stored ZIP
  is gone answers 409" pins the behaviour. It passed on the first run because the code was already right and only
  the contract lacked the response.
- [X] T019 (QA coverage) Scenarios for:
  - parallel uploads of one tile get consecutive versions (3 and 4);
  - fields may arrive after the file in the multipart body;
  - an upload over the limit stores nothing (inventory unchanged).

  Coverage-only: the behaviour was already correct, so these passed on the first run.
- [X] T020 (re-QA) Console bridge placement. With no `<head>`, the bridge was put before `<!DOCTYPE html>`, which
  switches the page to quirks mode. It now follows the POC fallback: after `<head…>`, else in a new `<head>` after
  `<html…>`, else after a leading doctype, else first. Tags inside HTML comments are ignored. Scenarios: doctype +
  no head, doctype only, `<head>` inside a comment (red first), and the bridge script run in a `node:vm` sandbox
  with a fake window and console, checking the posted message shape.
- [X] T021 (re-QA, existing behaviour) A malformed escape in a preview URL (`/api/previews/%E0%A4%A/`,
  `/api/previews/<token>/%E0%A4%A`) gave a 500 and an error-level log with a `URIError`, which anonymous callers
  could trigger at will. The error handler now maps `URIError` to 400 `BAD_REQUEST` in the envelope and logs it at
  `warn`. Outline "A malformed escape in the URL is a client error, not a server error" (red first).
- [X] T022 (re-QA, from T016) Side effects before the fence: `prepareEngine`/`prepareCore` upserted engine settings
  and book titles before the first fence, so a taken-over upload could still change them. Validation still runs
  first, but the upsert is now returned as a deferred `apply` that runs only after the first fence. The remaining
  check-then-act window is documented in `specs/002-cms-api-contract/review-notes.md` as a B-LATER-1 transaction
  requirement. New `content-items.fence.service.feature` (a claims double that can be taken over at a chosen fence
  check): "A taken-over upload changes no engine or book settings" (red first).
- [X] T023 (re-QA, from T016) Fence tests that kill the mutations QA found surviving:
  - "A takeover before the first blob write stores no file" (a recording object store);
  - "A takeover before the insert stores no item and removes its files";
  - "A completion by a former owner is ignored" (the claims mock alone);
  - "A slow claim release is still awaited before the error response" (release delayed 100 ms);
  - a deterministic race between two real requests. The first upload is held inside its file write until the
    scenario releases it, so the second request reliably gets 409 with `Retry-After: 5`, the first answers 201, and
    a third gets a 200 replay of the same item.

  Mutation runs on 2026-10-02, each failing at least one scenario:
  - fence before the first blob write removed → 2 fail;
  - fence before the insert removed → 1 fails;
  - mock `complete()` ignoring the owner → 1 fails;
  - `void abandon()` → 1 fails.

  The race scenario passed 5 runs in a row.
- [X] T024 (re-QA test hygiene; covers 002/003 test files)
  - The abort scenario now removes its `cl-abort-*` folder after each scenario (72 leftovers in `os.tmpdir()` were
    deleted once), and asserts that a temporary upload file existed before the disconnect and that nothing was
    stored.
  - "An upload over the limit stores nothing" also asserts that no object-store write happened (a recording
    wrapper) and that the temporary folder is empty.
  - The tampered-cookie coverage gains a real session id with one character changed.
  - The architecture check is now a tested function (`crossFeatureImports`). It catches relative cross-feature
    imports, double quotes and dynamic `import()`. The only allow-listed file is `src/shared/db/schema.ts`, the
    Drizzle aggregator the constitution sanctions. Its outline over synthetic sources would fail against the old
    single-quote, alias-only regex.
  - The contract role check now reports operations whose guard cannot be derived, instead of skipping them.
  - Fixed the wrong cross-reference in this file (parallel uploads are 003 T019, not T020), and added 003 T016 part
    1 to the "Red not observed" list in `specs/002-cms-api-contract/review-notes.md`.

## Final QA fixes (round 3)

- [X] T025 (QA D1, major) A taken-over upload still changed settings: `apply()` (engine/book settings) ran right
  after fence 1, before the blob writes and fences 2 and 3. `apply()` now runs after the last fence and after
  every blob write, just before `repository.insert`. The settings outline gains fence-2 and fence-3 rows for engine
  and core, and new scenarios check that a failed blob write changes no settings and that a first engine upload
  whose blob write fails creates no engine (red first: 7 rows failed on the old order).
- [X] T026 (QA D5, minor) `injectConsoleBridge` used regexes, so `<head data-x="a>b">` put the bridge inside the
  attribute, a `"<head>"` string in an inline script was taken for the head, and a page starting with a byte order
  mark lost it from the first position. A small tag scanner now finds the placement: it skips comments, reads
  quoted attribute values (in tags and doctypes), skips the contents of raw-text elements (`script`, `style`,
  `title`, `textarea` and similar) and keeps a leading BOM first. A new outline covers the quoted `>`, `"<head>"`
  in a script with and without a real head, `<style>`, `<title>`, `<header>`, a BOM with no doctype / a doctype / an
  html tag, a public doctype with a quoted `>` alone and before an attribute head, plus unclosed comments and
  scripts, `1 < 2` text, `<?xml ?>` and a late doctype (red first: 10 rows failed on the regex version).
- [X] T027 (QA D6, minor, from T024) The architecture check exempted `src/shared/db/schema.ts` entirely and
  skipped every `__tests__` file, so the aggregator could import any internals and a test could reach into another
  feature. Both exceptions now live in `crossFeatureImports`: the aggregator may only re-export a feature's
  top-level `<x>.schema(.ts)`, and a `__tests__` file is treated as part of its own feature, free to use that
  feature's internals but not another's. The repo walk no longer skips anything. Mutation rows cover `*.schema`
  versus repository/service/nested/alias imports from the aggregator, the same specifier from another shared file,
  and own-feature versus cross-feature imports from a test (red first: the `*.schema` rows failed without the
  narrowed exception). Putting back either broad exemption fails rows (mutations killed: whole-file exemption, an
  un-narrowed aggregator exemption, and a `__tests__` exemption).
- [X] T028 (QA coverage) The service-level release on failure (`content-items.uploads.ts`, the `catch` in
  `upload`) could become `void claims.release(…)` without any test failing: the existing slow-release scenario fails
  validation in the route and so only exercises `abandon`. A new API scenario fails inside the service (unknown
  engine slug, 400) with a 100 ms release, then retries the same key at once and expects 201; the `void` mutant now
  fails it (checked by hand, source restored). The three preview operations (`redirectPreview`, `getPreviewEntry`,
  `getPreviewAsset`) now document the 400 for a malformed percent-escape (new `MalformedEscape` response), and a
  contract rule requires a documented 400 on every operation whose path has a parameter (red first: it listed the
  three preview operations). The log outline gains the redirect route (`/api/previews/<token>%E0`).
- [X] T029 (QA minor 2, from T026) Bridge placement:
  - **Script before head.** When a `<script>` comes before the placement point (`<head>`, the new head after
    `<html>`, or the doctype), the bridge now goes right before that first script, so it runs first.
  - **Template.** `<template>` contents are skipped like raw text, so nothing inside a template is found or
    inserted there.
  - **Declarations.** `<!…>` and `<?…>` (doctype included) end at the first `>`, as browsers do, not at a
    quote-delimited one.
  - **Rows.** New rows cover an early script after the doctype, scripts before head with and without a real head,
    a template holding a head, a script and a whole page, a template before a real script, and quoted `>` in
    doctypes and `<?xml ?>`. Two T026 rows changed expectation for the new rules.
  - **Docs.** The doc comment and `docs/openapi.yaml` now say "before the first `<script>` element", and name the
    remaining exception: inline `on…` handlers on elements before the first script.
  - Red first: 10 rows failed.
