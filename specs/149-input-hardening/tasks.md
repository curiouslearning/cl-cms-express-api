# Tasks: Input hardening: NUL refused, database errors logged without values, letter pictures checked

**Input**: [spec.md](spec.md), [plan.md](plan.md)

**Tests**: required by the constitution (Principle III). Each behaviour task writes its Gherkin scenarios first, sees
them fail (red), then implements. One commit per task: its code, its tests and its `[X]`. New tests follow TESTSPEC
2.1: each rule once, at the lowest layer that proves it.

**Gates**: fast mode (the default). Before each commit: `npm run typecheck`, `npm run lint` and the tests of each
touched folder (`npx jest --maxWorkers=2 <folder>`); a test file that runs only on Postgres (`*.db.steps.ts`) runs
with `npm run test:db -- <paths> --coverageThreshold='{}'`; an `openapi.yaml` change runs the contract test; a
documents-only commit runs lint and the `env-docs`, `developer-spec.service` and `architecture` tests. The full gates
(`typecheck`, `lint`, `test:coverage`, `build`, `test:db`) run once on the head that is pushed (the project owner's
rule for this issue); CI runs them again on the pull request.

## Format: `[ID] [Story] Description`

---

## Phase 1: NUL (User Story 1)

- [X] T001 [US1] Helper and REST check. `src/shared/http/nul.ts` (`hasNul`, `findNul`, `refuseNul`); `Mount.nulCheck`
  in `src/app.ts` (false on `/api/mcp`, `/api/oauth` and the two `/.well-known/oauth-*` mounts), the middleware after
  the mount's body parser. Scenarios first: `src/shared/http/__tests__/nul.service.feature` (+ steps): a NUL in a
  string at any depth, in an array, in a key; clean text and other control characters pass; a body nested 100 000
  levels deep is checked; at most 20 places, in document order. `src/shared/http/__tests__/nul.api.feature`
  (+ `.api.steps.ts`): `POST /api/languages` with `displayNameNative` holding NUL is 400 naming it, and no language
  is created; `GET /api/phonemes?language=%00` is 400 naming `language`; `GET /api/library/snapshots/%00` is 400 for
  the URL path; the same body without a credential is 401.
- [X] T002 [US1] MCP. `nulInput` in `src/features/mcp/mcp.errors.ts`; `mcp.registry.ts` refuses before the schema
  parse. Scenario first (an MCP scenario, run on Postgres by `test:db`): `languages_create` with a `displayName`
  holding NUL answers `VALIDATION` with the hint, and `languages_list` does not show the language.
- [X] T003 [US1] OAuth. `src/features/mcp-oauth/mcp-oauth.validation.ts`: `text()` and `required()` refuse NUL.
  Scenarios first in `src/features/mcp-oauth/__tests__/mcp-oauth.api.feature`: register with a `client_name` holding
  NUL is 400 `invalid_client_metadata`; a token request form with NUL is 400 `invalid_request`;
  `GET /api/oauth/authorize?client_id=%00` is the 400 HTML error page.

## Phase 2: Log lines (User Story 2)

- [X] T004 [US2] `src/shared/http/logging.ts`: `isDatabaseError` recognises drizzle's `DrizzleQueryError` and an
  error whose cause is a driver error; the fields are the name, `code`, `routine`, `table`, `column`, `constraint`;
  `redact` sends an `Error` value through `errorFields`. Scenarios first: `logging.service.feature`, the query
  builder's error around a pg driver error (both real classes) holding an email in its parameters and a detail
  quoting a value: the fields name `DrizzleQueryError`, the code, routine, table, column and constraint, and hold
  neither the email, the detail nor the message; the same error placed in a log field is logged the same way (the
  existing scenario with the old fake shape stays). New `src/shared/http/__tests__/logging.db.feature`
  (+ `.db.steps.ts`): a query that fails on Postgres with an email among its parameters gives log fields with its
  SQLSTATE code and without the email.

## Phase 3: Letter pictures (User Story 3)

- [X] T005 [US3] `src/shared/http/media-types.ts`: `IMAGE_SIGNATURES` and `checkImageContent`;
  `src/features/phonics/phonics.media.ts` checks pictures in `accept`. Test helpers first, so existing picture
  uploads carry a real header (`test/support/api-steps.ts`, `phonics.service.steps.ts`). Scenarios first:
  `media-types.service.feature`, outlines for real PNG, JPEG and WebP heads passing and other formats, text and too few
  bytes refused with 415; `phonics.api.feature`, a file whose bytes are not a PNG uploaded as `image/png` is 415 and
  the letter has no picture; `library.image.mcp.feature`, a row in the refusal outline: text bytes as `image/png` is
  `VALIDATION` and the letter has no picture.

## Phase 4: Living documents

- [ ] T006 `docs/specs/DEVSPEC.md`: 6.1 (the NUL check in each mount's chain), 6.8 (database errors in the log), 7.2
  (`VALIDATION_ERROR` from the NUL check), 13.2 (pictures get a content check), 28.3 (MCP refuses NUL before the
  parse), 29.2 (OAuth text fields refuse NUL); fragment `docs/specs/changes/149-devspec.md`.
- [ ] T007 `docs/openapi.yaml`: text can't hold U+0000 (the `BadRequest` answer); the picture upload's description
  says its first bytes must match the declared type (its `415` is already listed). The contract test runs.
- [ ] T008 `docs/specs/TESTSPEC.md`: rows for `nul.service.feature`, `nul.api.feature` and `logging.db.feature` in
  section 31, the prose of sections 12, 27, 28 and 31 where the new scenarios sit, the requirement coverage rows R-41
  and R-45; fragment `docs/specs/changes/149-testspec.md`. The counts are left to the stamp.

`PRD.md` and `UISPEC.md` are unchanged: R-11, R-38, R-39, R-41 and R-45 already ask for what this branch makes true,
and the API serves no page.
