# Tasks: The contract, the README and the db failure lines say what the API does

**Input**: [spec.md](spec.md), [plan.md](plan.md)

**Tests**: required by the constitution (Principle III). The behaviour task sees its scenarios fail first (red), then
makes them pass. One commit per task: its code, its tests and its `[X]`.

**Gates**: fast mode (the team's default). Before each commit: `npm run typecheck`, `npm run lint` and the tests of the
files the commit touches: `npx jest src/shared/db` for `src/shared/db/`, with its Postgres steps for the touched code
(`scripts.db.steps.ts`, `startup.db.steps.ts`) through `npm run test:db -- <paths> --coverageThreshold='{}'`;
`npx jest src/features/activity-library` and the contract test for `docs/openapi.yaml`. A documents-only commit runs
lint, the `env-docs`, `developer-spec.service` and `architecture` tests and `npm run specs:check`. The full test
(`typecheck`, `lint`, `test:coverage`, `build`, `test:db`, `specs:check`) runs once, on the head that is pushed.

## Format: `[ID] [Story] Description`

---

## Phase 1: Behaviour

- [X] T001 [US1] `src/shared/db/startup.ts`: `isDatabaseFailure(error)`, true when the error or one of its causes
  carries a Postgres SQLSTATE (five digits or capital letters, the class starting with a digit or `F`, `H`, `P`, `X`)
  or one of `NETWORK_CODES`, or is pg-pool's connect timeout (`findTimeout`). `src/shared/db/cli.ts`: `describeFailure`
  gives `describeDatabaseError`'s hint only when it is true; anything else keeps its own message. Tests:
  `startup.service.feature` gains the outline "Only the database's own failures get the database hint" (a row per
  kind: SQLSTATE `42P01` and `XX000`, `ECONNREFUSED`, a query error wrapping `23505`, a wrapped connect timeout; not:
  `EACCES`, `ENOENT`, `EPERM`, `ERR_INVALID_ARG_TYPE`, an error wrapping `ENOENT`, an error wrapping one with no code,
  a value that is not an error); `cli.service.feature`'s failure outline gains the row "copy-export fails with a
  file-system error". Red first: with the function holding the old rule (any `code` or `cause`), the "not" rows and
  the new `cli.service` row fail; then the rule.

## Phase 2: The contract and the README

- [X] T002 [US2] `docs/openapi.yaml`: `createLanguage`'s `displayNameNative` loses `default: ''` and says an empty or
  missing value takes the display name; `updateLanguage`'s says an empty value is ignored, so it cannot be cleared;
  the activity library's description and `TierSummary.newest` say `newest` is the highest version and a Publish ships
  the version each language manifest pins (#121). The same sentence in `activity-library.types.ts` (`TierSummary`) and
  `activity-library.tree.ts` (`summaryOf`) is corrected.
- [X] T003 [US3] `README.md` "Getting started": after `npm run dev` (whose first start writes the seeded uploads' ZIPs
  and icons), from a second terminal, `npm run db:backfill-packs -- --dry-run`, then `npm run db:backfill-packs`, and
  why (until then every seeded pack is not ready, `422 PACK_NOT_READY`), pointing to "Backfilling packs".

## Phase 3: Living documents

- [X] T004 `docs/specs/DEVSPEC.md` section 33: how a db command's failure reads (one stderr line, never a password; the
  database hint only for the database's own failures; any other failure, a file-system error included, keeps its
  message); fragment `docs/specs/changes/152-devspec.md`.
- [X] T005 `docs/specs/TESTSPEC.md` section 34: `startup.service` shows which failures get the database hint and
  `cli.service` a `copy-export` that cannot write its bundle; fragment `docs/specs/changes/152-testspec.md`. Counts
  left to the stamp.

## Phase 4: The end

The independent review's findings, if any, become tasks here, one commit each. The last task records the full test in
TESTSPEC section 42 (fragment `docs/specs/changes/152-testspec-42.md`, counts only, no commit id), before the run.

The independent review (a separate reviewer, read only) found three to fix and three nits; each change below is its
own task and commit.

- [X] T006 [US1] Review finding 2. A database failure with no code that drizzle wraps (a connection closed while
  connecting: `DrizzleQueryError` around "Connection terminated unexpectedly") lost its "database error" label.
  `isDatabaseFailure` also counts an error along the chain that is drizzle's `DrizzleQueryError` (by class, or by
  name), as DEVSPEC 6.8 counts a database error; a row in the `startup.service` outline, red first. DEVSPEC 33,
  TESTSPEC 34 and spec.md say so; a line in each fragment.
- [X] T007 Review finding 1. A network failure on the way to a GCS bucket (the HTTP client's `FetchError` or
  `GaxiosError`, `ECONNREFUSED`) carries the same codes as a lost database connection and still reads "cannot reach
  Postgres", as before this branch; DEVSPEC 33 and spec.md said an object store's failure never does. Both now say
  what the code does: an object store's refusal (an HTTP status) keeps its own message; a network code counts
  whichever client raised it. A line in the DEVSPEC fragment.
- [X] T008 [US2] Review finding 3. The MCP tool `languages_create` published `displayNameNative` with `default: ""`,
  generated from the create body's `.default('')`. The field is optional and described instead (trimmed; an empty or
  missing value takes the display name); the service already copies the display name for both. A
  `languages.tools.service` scenario reads the tool's input schema, red first. spec.md and a TESTSPEC fragment line.
- [X] T009 Review finding 4 (nit). In `activity-library.tree.ts` the comment on `versionsOf` called `pickLiveVersion`'s
  pick the live version, and `summaryOf`'s said only that it "decides": both say it picks the newest. The name and
  comment of `pickLiveVersion` itself (`language-apps`) are left as they are.
- [X] T010 Review finding 6 (nit). spec.md names "Connection terminated due to connection timeout" as pg-pool's, not
  pg's; the outline's timeout row uses pg-pool's shape (the timeout error has no cause of its own).
- [X] T011 TESTSPEC section 42: the full test of the branch, with its counts (fragment `152-testspec-42.md`), written
  before the run.
- [X] T012 Review finding 5 (nit). DEVSPEC 6.3.1's table said a token's upload reaches the apps "At the next Publish";
  since #121 a new version ships only once a language manifest pins it. The row says so; a line in the DEVSPEC
  fragment.
- [X] T013 DEVSPEC 6.8 told how its rule on the database's own message was settled instead of stating it; it now states
  the rule (the message is left out of the log, as it can quote a value). A line in the DEVSPEC fragment.
- [X] T014 TESTSPEC section 42's entry (fragment `152-testspec-42.md`) names every review task, T012 and T013
  included. Counts unchanged.

`PRD.md` and `UISPEC.md` are unchanged: no requirement or screen changes. DEVSPEC 12.2 and 18 already say what create,
update and the Activity library do.
