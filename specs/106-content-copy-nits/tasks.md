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
- [ ] T002 [US2] (nit 5) `--api-base` against `PUBLIC_API_BASE`. `load.ts` `targetApiBase`: when `--api-base` and the
  settings' base are both known and differ, exit 5 naming both, before the source-base check (load and verify).
  Scenarios: `copy-load.service.feature` "An --api-base that is not the target's PUBLIC_API_BASE is refused" (marked
  and unmarked outline); `copy-verify.service.feature` "The verify refuses an --api-base that is not the target's
  PUBLIC_API_BASE"; `copy-commands.service.feature` "--api-base and PUBLIC_API_BASE must agree" (load and verify
  through the commands, with a trailing `/` example that passes); `copy.db.feature` end-to-end scenario: a verify with
  another `PUBLIC_API_BASE` is refused (new step binding the settings' base). `docs/content-copy.md` (API base
  section, load table) and the runbook ("Running the commands", step 4's exit 5).
- [ ] T003 [US3] (nit 7) Typed-link warning. `src/shared/db/copy/api-base.ts`: `typedLinksUnderBase(versions, base)`
  (every `...Url` string in `data` under the base: equal, or followed by `/`, `?` or `#`). `export.ts`: the report
  carries them; `formatExportReport` prints one `warning:` line each before the last line. Scenarios:
  `copy-export.service.feature` "The export warns about typed links under the source's API base" and "A typed link
  under another host or in a language left out is not warned about"; `copy.db.feature` end-to-end scenario checks the
  warning. `docs/content-copy.md` (API base section: what to do with the warning) and the runbook step 2's check.

## Phase 2: Documents

- [ ] T004 [US4] (nit 1) Runbook: a step 4b listing `static/packs/` and `static/icons/` of prod's content bucket and
  saving the empty output as `content-before.txt` with the cutover record; the precondition names it; "Undo" step 4
  removes the prefixes whole only when that record exists and is empty, otherwise key by key. Documents only.
- [ ] T005 [US4] (nit 4) Runbook: step 2's "If it fails" says URLs under more than one base are a code or data
  decision, not a flag change; the preparation list gains a rehearsal `copy-export` against test into a scratch
  folder before the cutover day (an instruction to the operator). Documents only.
- [ ] T006 [US4] (nit 6) Runbook "What steps 5b and 6 change": the backfill deletes and re-extracts copied pack files
  of an item whose `manifest.json` is missing (possible after an `--allow-missing` export), so step 7 may show
  `file content static/packs/<id>/... differs`. Documents only.
- [ ] T007 [US4] (nit 3) `docs/content-copy.md`: the export's refusals in the code's order (folder, head, language);
  the header comment of `src/shared/db/copy/load.ts` gives the load's order. Documents and a comment only.

## Phase 3: Living documents

- [ ] T008 `docs/specs/DEVSPEC.md` section 33.1 (load order of work rewritten in the code's order; Cache-Control by
  driver; `--api-base` against `PUBLIC_API_BASE`, exit 5; the export's typed-link warning) and section 33's exit 5;
  Status v0.16, Last updated 2026-12-15, trace targets citing TESTSPEC v0.18; one change-log line.
- [ ] T009 `docs/specs/TESTSPEC.md` section 34 (counts and text) and section 1's scenario lines; Status v0.18, Last
  updated 2026-12-15, trace targets citing DEVSPEC v0.16; one change-log line.

`docs/specs/PRD.md` and `UISPEC.md` stay unchanged: R-50's wording already covers the changes.

## Dependencies

T001 → T002 → T003 (each edits `load.ts`, the load feature or the report the next reads) → T004 → T005 → T006 →
T007 → T008 → T009.

## Notes

- Exactly one commit per task (code + tests + `[X]`).
- Checkpoints are agent self-checks, not human review stops.
