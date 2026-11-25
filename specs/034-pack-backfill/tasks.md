---

description: "Tasks for spec 034, backfill packs (CLT-205)"
---

# Tasks: Backfill packs and icons of existing content items

**Jira**: [CLT-205](https://curiouslearning.atlassian.net/browse/CLT-205)

**Input**: [spec.md](spec.md), [plan.md](plan.md), [research.md](research.md), [data-model.md](data-model.md),
[contracts/backfill-packs.md](contracts/backfill-packs.md), [quickstart.md](quickstart.md)

**Prerequisites**: branch `claude/clt-205-backfill-4048cf` from `main` (`74fa79b`). No migration.

**Tests**: MANDATORY (constitution III). Each task's scenarios are written first and seen failing (red), then made to
pass, and committed with the code.

## Format: `[ID] [P?] [Story] Description`

## Commits (constitution VIII)

- One task = one commit: its code, its scenarios and its `[X]` here. `npm run typecheck`, `npm run lint`,
  `npm run test:coverage` (>= 80%) and `npm run test:db` pass before every commit.
- Subject `<type>(pack-backfill): <TaskID> <summary> (CLT-205)`; body `Spec: specs/034-pack-backfill/tasks.md#<TaskID>`
  and trailer `Refs: CLT-205`.

---

## Phase 1: Spec

- [X] T001 Spec artifacts `specs/034-pack-backfill/` (spec, plan, research, data model, contract, quickstart, tasks,
  checklist), one `docs(pack-backfill)` commit.

## Phase 2: Foundation

- [X] T002 [US1] The repository's update accepts the pack values: `ContentItemPatch` gains `packBytes`,
  `packFileCount`, `iconBytes`, `iconSha256` (`src/features/content-items/content-items.repository.ts`).
  - Scenario (`content-items.repository.feature` + `.contract.ts`, mock in `npm test`, Postgres in `test:db`):
    "Updating an item records its pack values and keeps the rest".

## Phase 3: The backfill (US1 to US4)

- [X] T003 [US1–US4] `backfillPacks`, `formatBackfillReport` and `backfillNeedsAttention` in
  `src/features/content-items/content-items.backfill.ts`, exported from `index.ts` (plan "Backfill"; FR-001 to FR-008,
  FR-010, FR-012).
  - New `__tests__/content-items.backfill.service.feature` + `.steps.ts` (mock repository, memory stores seeded with
    the fixture blobs). Scenarios:
    - US1: every fixture item gets its pack (equal to `extractPack` of its stored ZIP), its icon and its row values;
      engine and core items and a language item without a stored icon get no icon; the stored files and the other
      columns are unchanged.
    - US2: a second run skips all and writes nothing; a half-written pack is cleaned and redone (and an unrelated
      object stays); a complete pack with empty row values gets them from the stored manifest without a rewrite; a
      missing public icon is copied; an existing public icon with empty row values gives them; a second conflict fails
      the item.
    - US3: a missing stored ZIP and a missing stored icon are "missing", nothing written, the run goes on; a refused
      ZIP (case clash) is "failed" with spec 028's message and leaves no object; a store that fails is "failed"; an
      invalid stored manifest is "failed" and is not deleted; language items with no icon are listed; the report lines
      and totals; `backfillNeedsAttention`.
    - US4: a dry run over every state writes nothing and plans the steps.

## Phase 4: The command (US5)

- [X] T004 [US5] `db backfill-packs` (`src/shared/db/backfill-packs.ts`, registered in `cli.ts`; the at-head check
  shared with `register-library`), `loadContentStoreConfig` and `loadPackLimits` in `src/config/env.ts`,
  `npm run db:backfill-packs` in `package.json` (FR-009, US5).
  - Scenarios: `src/config/__tests__/env.feature` (the two loaders); new `src/shared/db/__tests__/backfill-packs.service.feature`
    (flags, exit 2 with the usage); new `backfill-packs.db.feature` on Postgres (dry run writes nothing; a real run
    fills every seeded row and the content store; a second run skips all; a missing stored ZIP exits 1 with the report;
    exit 5 without `--deployment` on a marked database; exit 7 with a pending migration); `scripts.db.feature` usage line.

## Phase 5: Docs

- [X] T005 [US5] README: "Backfilling packs (CLT-205)" (what it does, the test VM commands, local use, exit codes, the
  report) and the Operations row (FR-011, AC6).

## Phase 6: Before merge

- [X] T006 QA verification by an independent agent: every acceptance scenario against code and tests, the four gates
  and the build. Findings become new tasks (T008 onward), one commit each.
  - **Done** 2026-11-25 by an independent verifier agent (not the implementer): **PASS WITH ISSUES**, no blocker or
    major. Re-ran the backfill service scenarios (14/14), the backfill-packs Postgres scenarios (17/17) and
    `npm run build` (`dist/server.js`, `dist/db.js`); every AC and FR verified, AC6 partial only because the VM commands
    cannot run here (they are the register-library commands with the command name changed; Miguel runs them).
  - Minor 1 (the stderr line differs from the contract) → T010. Minor 2 (a dry run cannot see a ZIP the real run will
    refuse), minor 4 (two runs at once) and residual risks: documented; minor 4 is fixed by T008. Minor 3 (VM commands
    unverified): Miguel action. Minor 5 (T005 uncommitted at the time): committed as `5a41447`.
- [X] T007 Code review of the branch diff by an independent reviewer; real findings become new tasks.
  - **Done** 2026-11-25 by an independent code-reviewer agent (`/code-review` high, as a backend-operations
    specialist): CHANGES REQUESTED, 2 Important and 7 nits. All Important findings and the nits that point at real
    behaviour are fixed below; the reviewer's two "no change needed" points (each ZIP held in memory; the uploads store
    opened before the checks, as register-library does) stay as documented.

## Phase 7: Review and QA findings

- [X] T008 Review Important 1: two runs at once could delete a pack the other run was completing (the clean step), leaving
  a manifest over missing files that every later run skips. The command now runs under a transaction-level Postgres
  advisory lock on a connection of its own (`runExclusively`, two pool connections for this command); a second run
  exits 1 before anything is done. The only other writer of a pack's keys is that item's own upload, which finishes
  before its row exists. Scenario (`backfill-packs.db.feature`): a run while another session holds the lock.
- [ ] T009 Review Important 2: the command's content-store settings skipped the API's checks, so
  `GCS_CONTENT_BUCKET` = the uploads bucket would have written public packs into the private bucket.
  `loadContentStoreConfig` now runs `checkContentSettings`. Scenarios (`env.feature`): same bucket, http public base.
- [ ] T010 Review nits and QA minor 1, in `content-items.backfill.ts`, `backfill-packs.ts`, `cli.ts` and the
  contract: the dry run plans the row step only for empty values and checks a stored manifest it would use; a stored
  manifest must name the item's id and version; an icon write that fails after landing is removed; row values that
  differ from the content store fail the item (the row is left as it is); a row deleted during the run fails the
  item; clean-up warnings go to stderr; the contract's stderr wording matches the code. Scenarios: 6 in
  `content-items.backfill.service.feature`.

## Dependencies

T002 → T003 → T004 → T005 → T006/T007 → T008, T009, T010. T003 needs T002's patch type; T004 calls T003; T005 documents T004.
