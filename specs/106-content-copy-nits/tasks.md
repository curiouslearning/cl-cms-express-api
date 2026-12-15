# Tasks: Content copy review nits

**Input**: [spec.md](spec.md), [plan.md](plan.md), [research.md](research.md),
[contracts/copy-cli.md](contracts/copy-cli.md), [quickstart.md](quickstart.md)

**Tests**: required by the constitution (Principle III). Each behaviour task writes its Gherkin scenarios first, sees
them fail for the right reason (red), then implements. One commit per task: its code, its tests and its `[X]`.

**Gates**: before every commit, one at a time in the foreground: `npm run typecheck`, `npm run lint`,
`npm run test:coverage -- --maxWorkers=2`. `npm run test:db` cannot run on this machine (no Docker); CI's `test-db`
job runs it on the pull request, and each commit body says so.

**Docs**: each behaviour task updates `docs/content-copy.md` (and the runbook where it describes the behaviour) in
the same commit. Both documents keep their "not yet cleared to run against production" notice.

## Format: `[ID] [Story] Description`

---

## Phase 1: Behaviour

- [X] T001 [US1] (nit 2) Cache-Control by driver. `src/shared/db/copy/load.ts`: `conflictOf(existing, file, driver)`
  compares the Cache-Control when the target store's driver is not `local`, a missing value as none; both callers
  (the check before the apply and a file another writer put meanwhile) pass `target.stores[file.store].driver`.
  Scenarios in `copy-load.service.feature`: "A public file already there with the same bytes but no Cache-Control is
  a conflict on GCS" and "A local store does not compare Cache-Control". `docs/content-copy.md`: the load table's file
  row and apply step 1.
- [X] T002 [US2] (nit 5) `--api-base` against `PUBLIC_API_BASE`. `load.ts` `targetApiBase`: when `--api-base` and the
  settings' base are both known and differ, exit 5 naming both, before the source-base check (load and verify).
  Scenarios: `copy-load.service.feature` "An --api-base that is not the target's PUBLIC_API_BASE is refused" (marked
  and unmarked outline); `copy-verify.service.feature` "The verify refuses an --api-base that is not the target's
  PUBLIC_API_BASE"; `copy-commands.service.feature` "--api-base and PUBLIC_API_BASE must agree" (load and verify
  through the commands, with a trailing `/` example that passes); `copy.db.feature` end-to-end scenario: a verify with
  another `PUBLIC_API_BASE` is refused (new step binding the settings' base). `docs/content-copy.md` (API base
  section, load table) and the runbook ("Running the commands", step 4's exit 5).
- [X] T003 [US3] (nit 7) Typed-link warning. `src/shared/db/copy/api-base.ts`: `typedLinksUnderBase(versions, base)`
  (every `...Url` string in `data` under the base: equal, or followed by `/`, `?` or `#`). `export.ts`: the report
  carries them; `formatExportReport` prints one `warning:` line each before the last line. Scenarios:
  `copy-export.service.feature` "The export warns about typed links under the source's API base" and "A typed link
  under another host or in a language left out is not warned about"; `copy.db.feature` end-to-end scenario checks the
  warning. `docs/content-copy.md` (API base section: what to do with the warning) and the runbook step 2's check.

## Phase 2: Documents

- [X] T004 [US4] (nit 1) Runbook: a step 4b listing `static/packs/` and `static/icons/` of prod's content bucket and
  saving the empty output as `content-before.txt` with the cutover record; the precondition names it; "Undo" step 4
  removes the prefixes whole only when that record exists and is empty, otherwise key by key. Documents only.
- [X] T005 [US4] (nit 4) Runbook: step 2's "If it fails" says URLs under more than one base are a code or data
  decision, not a flag change; the preparation list gains a rehearsal `copy-export` against test into a scratch
  folder before the cutover day (an instruction to the operator). Documents only.
- [X] T006 [US4] (nit 6) Runbook "What steps 5b and 6 change": the backfill deletes and re-extracts copied pack files
  of an item whose `manifest.json` is missing (possible after an `--allow-missing` export), so step 7 may show
  `file content static/packs/<id>/... differs`. Documents only.
- [X] T007 [US4] (nit 3) `docs/content-copy.md`: the export's refusals in the code's order (folder, head, language);
  the header comment of `src/shared/db/copy/load.ts` gives the load's order. Documents and a comment only.

## Phase 3: Living documents

- [X] T008 `docs/specs/DEVSPEC.md` section 33.1 (load order of work rewritten in the code's order; Cache-Control by
  driver; `--api-base` against `PUBLIC_API_BASE`, exit 5; the export's typed-link warning) and section 33's exit 5;
  Status v0.16, Last updated 2026-12-15, trace targets citing TESTSPEC v0.18; one change-log line.
- [X] T009 `docs/specs/TESTSPEC.md` section 34 (counts and text) and section 1's scenario lines; Status v0.18, Last
  updated 2026-12-15, trace targets citing DEVSPEC v0.16; one change-log line.

## Phase 4: Independent review of pull request #108

- [X] T010 (B, C) API bases compared by URL. `src/shared/db/copy/api-base.ts`: `sameApiBase(a, b)` (scheme, host and
  port as `new URL()` serialises them, path without trailing slashes). `load.ts` `targetApiBase` uses it for the
  `PUBLIC_API_BASE` check and the source-base refusal (load and verify). Stale comments on `settingsApiBase` in
  `load.ts` and `verify.ts` corrected. Scenarios: `copy-load.service.feature` "The source's API base is refused
  whatever the case of its host or an explicit default port" (outline) and "An --api-base that differs from
  PUBLIC_API_BASE only in the case of its host passes"; `copy-verify.service.feature` "The verify refuses the source's
  API base with its host in capitals". `docs/content-copy.md` API base section.
- [X] T011 (E) Warnings counted. `api-base.ts`: the typed-link scan compares scheme, host and port as T010 does.
  `export.ts`: the last line adds `<n> typed link warning(s)`. Scenarios: `copy-export.service.feature` "The export's
  last line counts the typed link warnings" and "A typed link with its host in capitals is warned about".
  `docs/content-copy.md`: what the scan covers and does not; runbook step 2 saves the report to a file.
- [X] T012 (A) Runbook step 4b and Undo step 4: access proved, one command per prefix with separate stdout and stderr
  files and exit codes, the record's contents, the exact definition of empty, the bucket check, the unconfirmed
  gcloud output and the operator task in the preparation list; until confirmed, Undo uses the one-by-one path.
  Documents only.
- [X] T013 (D) Runbook rehearsal: free space on the bundle's disk against the expected bundle size (or `--out` on
  another disk), and the long read snapshot instead of "safe while staff work". Documents only.
- [X] T014 (F) `docs/content-copy.md` load table: invalid settings fail at config loading (exit 1) after the marker
  and before the head; exit 1 for a bundle without a source API base just before exit 2. Documents only.
- [X] T015 `docs/specs/DEVSPEC.md` 33.1 (base comparison, warning count, the two check-order additions); Status,
  Last updated, trace targets, change-log line.
- [X] T016 `docs/specs/TESTSPEC.md` section 34 and section 1 recounted from the tree, section 42 CI's run on
  `08ea16b`; Status, Last updated, trace targets, change-log line.

## Phase 5: Second review of pull request #108

- [X] T017 (Important, nit 5) `load.ts` `targetApiBase`: with `PUBLIC_API_BASE` set, return its spelling; without it,
  refuse an `--api-base` with a user name or password (exit 2); refuse the source's base under either scheme
  (`api-base.ts` `sameApiBaseAnyScheme`, `hasUserInfo`). Scenarios: `copy-load.service.feature` the case scenario
  expects the settings' spelling, "A user name and password in --api-base never reach a document", "Without
  PUBLIC_API_BASE, an --api-base with a user name or password is refused", the source-base outline gains
  `http://test.example.org`; `copy-verify.service.feature` "A load and a verify given the base in different
  spellings agree". `docs/content-copy.md` API base section and load table.
- [X] T018 (nits 1 to 4) `docs/prod-cutover-runbook.md`: `0 already present` on step 4's first dry run, the
  one-by-one Undo by listing, the timestamped record folder, the fifth confirmation case, the rehearsal's estimate
  and step 2's free-space check. Documents only.
- [X] T019 `contracts/copy-cli.md` (the export's last line, the `PUBLIC_API_BASE` check and the written spelling) and
  `docs/specs/DEVSPEC.md` 33.1; Status, Last updated, trace targets, change-log line.
- [X] T020 `docs/specs/TESTSPEC.md` section 34 and section 1 recounted from the tree; Status, Last updated, trace
  targets, change-log line.

## Phase 6: Third review of pull request #108

- [X] T021 (5, 6) `src/config/env.ts`: `PUBLIC_API_BASE` refuses a query, a fragment, a user name or password;
  `copy-commands.ts` `apiBaseFlag` inherits them and its message shows no user name or password; `load.ts`
  `targetApiBase` refuses a user name or password first. Scenarios: `env.service.feature` three refused values;
  `copy-commands.service.feature` "--api-base takes no user name, password, query or fragment" (outline) and "A
  refused --api-base never shows its user name or password"; `copy-load.service.feature` the second review's
  credentials scenario becomes "An --api-base with a user name or password is refused even when PUBLIC_API_BASE is
  set, without showing them". `.env.example`, `env.README.md`, `docs/content-copy.md`.
- [X] T022 (1 to 4) `docs/prod-cutover-runbook.md`: Undo trusts the record only after a completed listing; `0 already
  present` on the first dry run only; how to find the keys already present; the record block in a subshell.
  Documents only.
- [X] T023 `contracts/copy-cli.md` and `docs/specs/DEVSPEC.md` (section 4's `PUBLIC_API_BASE` row, 33.1); Status,
  Last updated, trace targets, change-log line.
- [ ] T024 `docs/specs/TESTSPEC.md` sections 1 and 34 recounted from the tree, and the env scenarios' section if it
  counts them; Status, Last updated, trace targets, change-log line.

`docs/specs/PRD.md` and `UISPEC.md` stay unchanged: R-50's wording already covers the changes.

## Dependencies

T001 → T002 → T003 (each edits `load.ts`, the load feature or the report the next reads) → T004 → T005 → T006 →
T007 → T008 → T009 → T010 → T011 → T012 → T013 → T014 → T015 → T016 → T017 → T018 → T019 → T020 → T021 → T022 → T023 → T024.

## Notes

- Exactly one commit per task (code + tests + `[X]`).
- Checkpoints are agent self-checks, not human review stops.
