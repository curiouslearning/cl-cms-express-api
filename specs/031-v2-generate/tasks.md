# Tasks: Generate the v2 files (pure function)

**Jira**: [CLT-207](https://curiouslearning.atlassian.net/browse/CLT-207)

**Input**: [spec.md](spec.md), [plan.md](plan.md), [research.md](research.md), [data-model.md](data-model.md),
[contracts/v2-generate.md](contracts/v2-generate.md), [quickstart.md](quickstart.md)

**Tests**: MANDATORY (constitution Principle III). Each task includes the Gherkin scenarios and step definitions that
cover its code; tests are not split into separate tasks that would be committed failing.

3 task commits (T001 to T003). One pull request. The tasks follow the recommended answers to Q1 to Q4 (spec
"Open questions"); research.md R1, R7, R8, R9 say what changes for another answer. **Do not start before Miguel has
reviewed the spec.**

- All tasks: `cl-cms-express-api`, `express-api-dev`, worktree `.ai-workspace/cl-cms-express-api-clt207`, branch
  `feature/031-v2-generate`. One commit per task, subject `<type>(v2-publish): <TaskID> <summary> (CLT-207)`, body
  `Spec: specs/031-v2-generate/tasks.md#<TaskID>` and `Refs: CLT-207`, plus the `[X]` for the task.
- Scenarios first, seen to fail (Red). `npm run typecheck`, `npm run lint`, `npm run test:coverage` (>= 80%) pass
  before each commit, run one at a time in the gate container. No task touches the database, so `npm run test:db` is
  not needed (run once before the PR as a sanity check).
- Test helper `src/features/v2-publish/__tests__/v2-publish.snapshot.ts` (created in T001, used by all three step
  files): `visibleApp(overrides)` returns a `LanguageApp` that the builder would mark visible (two-tier `ftm` by
  default: packs engine + lang with sizes, an icon at `iconPath(<lang pack id>)`, engine settings with a filled URL,
  `problems: []`, `visible: true`); table rows can set `engine`, `book`, `title`, `order`, `state`, `problem`,
  `visible`, `userType`, `url`; `language(code, fields)` returns the seven language fields (status `active`, Latin,
  ltr by default); `snapshot(rows)` assembles a `V2Snapshot` (revision 1, `2026-11-20T09:30:00.000Z` by default).

## Phase 1: User Story 1 - The files to publish come from one function (P1)

- [ ] T001 [US1] Add `generateV2Files` with publish selection, field mapping and validation (AC1-AC5, AC8-AC11;
  FR-001 to FR-006, FR-008 to FR-012; research R1 to R7, R9, R10). `feat`.
  - **Red first** `src/features/v2-publish/__tests__/v2-publish.generate.feature` + `v2-publish.generate.steps.ts`
    (plus the helper above), one scenario per spec US1 acceptance scenario:
    1. `active` language with 2 visible apps → index entry `appCount: 2`; its file has the 2 app ids in list order.
    2. `active` language with an empty app list, and one whose apps are all blocked → no file, not in the index.
    3. `draft` and `retired` languages with visible apps → no file, not in the index.
    4. no publishable language (empty snapshot; and only a draft language) → the map has exactly
       `static/v2/index.json`, whose `languages` is `[]`.
    5. blocked apps (one with problem `missing-icon` and `visible: false`, one `off`, one `removed`) next to one visible
       app → only the visible app is written; `appCount: 1`.
    6. RTL: language `arabic`, script `Arabic`, direction `rtl` → index entry has both.
    7. language field mapping (`displayName` → `name`, `displayNameNative` → `nativeName`, `languageInEnglishName` →
       `englishName`, `script`, `direction`, `code`).
    8. three-tier app `crwp:my-family` → `id`, `engine`, `book`, packs `engine, core, lang` with only `kind, id, size`
       (no `version`).
    9. title override → `title` is the app list's title.
    10. order override: the app list order (saved order puts "Zebra" before "Apple") is kept.
    11. URL: the app's `url` is the builder's filled URL (`https://apps.curiouslearning.org/crwp/?book=my-family&lang=spanish`),
        no `{` or `}`.
    12. AC10: every icon path matches `^static/icons/[^/]+\.png$`; no text contains `https://storage.googleapis.com`
        or the string `gs://`; packs have exactly the keys `kind, id, size`.
    13. revision 7 and `2026-11-20T09:30:00.000Z` → index has both; every language file has `revision: 7`; every
        file `schemaVersion: 2`.
    14. languages given as Swahili, Arabic, English (and two with the same English name, codes `b` then `a`) → index
        order by `englishName`, then `code`.
    15. End to end with the real builder: the app list comes from `assembleLanguageApps` (public export of
        `@/features/language-apps`) with plain inputs (ftm two-tier and crwp three-tier with an override title and
        order) → the language file holds those apps, in that order, with those titles, and passes the validator.
  - **Change**:
    - `src/features/v2-publish/v2-publish.types.ts`: `V2SnapshotLanguageFields`, `V2SnapshotLanguage`, `V2Snapshot`,
      `V2Files` (data-model.md).
    - `src/features/v2-publish/v2-publish.errors.ts`: `V2GenerateError` (`file`, `issues`, message format of R8).
    - `src/features/v2-publish/v2-publish.generate.ts`: `generateV2Files(snapshot, validator = createV2Validator())`:
      destructure the language fields (R10), publish rule (R5), `toV2App` with explicit null checks that throw
      `V2GenerateError` (R7), object literals in the example key order (R4), local code-unit comparator (R6),
      `languagePath` / `indexPath` keys, validate each file and throw on the first failing one (R8), build the map
      (language files in index order, then the index).
    - `src/features/v2-publish/index.ts`: exports per contracts/v2-generate.md, header comment naming spec 031.
    - `src/features/language-apps/language-apps.live-version.ts`: add `'src/features/v2-publish'` to
      `LIVE_VERSION_GUARDED_FOLDERS` (and update its doc comment); `language-apps.live-version.feature`: add
      `And the guarded folders should include "src/features/v2-publish"` (the existing guard scenario then also
      scans the new folder and must pass).
  - **Check**: the architecture test passes (the new folder has `index.ts`; only public imports).

## Phase 2: User Story 2 - The function never returns an invalid file (P1)

- [ ] T002 [US2] Refuse invalid files and broken snapshots with an error that names the file and field (AC6; FR-006,
  FR-007; research R7, R8). `feat`.
  - **Red first** `src/features/v2-publish/__tests__/v2-publish.errors.feature` + `v2-publish.errors.steps.ts`:
    1. `active` language with visible apps and an empty `displayNameNative` → throws `V2GenerateError` with `file`
       `static/v2/index.json` and an issue at `/languages/0/nativeName` (Q4: no fallback).
    2. Scenario outline: revision `0` → `/revision`; publish time `2026-11-20T09:30:00+02:00` → `/publishedAt`;
       `2026-02-30T09:30:00.000Z` → `/publishedAt` (real-day check) — each names `static/v2/index.json`.
    3. a visible app with an empty title → `file` `static/v2/languages/<code>.json`, issue `/apps/0/title`.
    4. Scenario outline: a visible app with `engine: null`, `engine.url: null`, `engine.userType: null`,
       `icon: null`, a pack with `size: null` → throws naming the language file, `/apps/<i>/<field>` and the app id.
    5. a language whose code differs from its app list's `langCode` → throws naming the code (`/langCode`).
    6. the same code twice (one `active`, one `draft`) → throws naming the code (`file` `static/v2/index.json`).
    7. the error message starts with `Invalid v2 file <file>:` and lists every issue as `<path> <message>`;
       `error.file` and `error.issues` hold the same data; `error.name` is `V2GenerateError`.
    8. a failing language file and a failing index in one snapshot → the error names the language file (first in
       output order).
    9. a passed-in validator is used (a fake validator that refuses every index → the error carries the fake's issue),
       and the snapshot object is not mutated by a call (deep-equal to a copy taken before).
  - **Change**: `v2-publish.generate.ts`: the snapshot checks of R8 (code vs `langCode`, duplicate codes) before
    mapping; message format and issue paths of the T001 null checks aligned with the scenarios; `v2-publish.errors.ts`
    if the message format needs it.

## Phase 3: User Story 3 - Same input, same bytes (P1)

- [ ] T003 [US3] Prove byte-identical output and reproduce the spec 026 examples (AC7; FR-009; research R3, R4).
  `test` (tests only; if a scenario fails, the fix to `v2-publish.generate.ts` goes in this commit and the type
  becomes `feat`).
  - **Red first** `src/features/v2-publish/__tests__/v2-publish.determinism.feature` +
    `v2-publish.determinism.steps.ts`:
    1. the same snapshot generated twice → same map keys in the same order, identical texts.
    2. the snapshot's languages reversed and shuffled → output identical to the original.
    3. golden: a snapshot that describes the spec 026 examples (revision 42, `2026-11-13T10:00:00.000Z`; `arabic`
       rtl/Arabic with the ftm app; `spanish` with ftm and `crwp:my-family`, ids, sizes, icons and URLs as in
       `src/features/v2-format/examples/`) → the map keys are `static/v2/languages/arabic.json`,
       `static/v2/languages/spanish.json`, `static/v2/index.json`, and each text equals
       `JSON.stringify(JSON.parse(<example file>))` (read with `fs` from `src/features/v2-format/examples/`).
    4. every text is compact (no newline, no indentation) and `JSON.parse` + `JSON.stringify` returns the same text.

## Dependencies

- T001 → T002 → T003 (same files; run in order). No task depends on another repository.

## Before the PR (not tasks)

- QA agent pass (spec acceptance criteria, gates, commit hygiene); its findings become new tasks T004+.
- If Miguel answered Q1 to Q4 differently, research.md says what moves; update spec/plan/tasks first (a `docs` commit).
