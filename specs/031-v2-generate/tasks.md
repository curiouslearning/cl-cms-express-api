# Tasks: Generate the v2 files (pure function)

**Jira**: [CLT-207](https://curiouslearning.atlassian.net/browse/CLT-207)

**Input**: [spec.md](spec.md), [plan.md](plan.md), [research.md](research.md), [data-model.md](data-model.md),
[contracts/v2-generate.md](contracts/v2-generate.md), [quickstart.md](quickstart.md)

**Tests**: MANDATORY (constitution Principle III). Each task includes the Gherkin scenarios and step definitions that
cover its code; tests are not split into separate tasks that would be committed failing.

3 task commits (T001 to T003). One pull request. Q1 to Q4 are resolved by the TL; the TL, PM and architect review
fixes are applied (2026-11-20). **Do not start before Miguel has reviewed the spec.**

- All tasks: `cl-cms-express-api`, `express-api-dev`, worktree `.ai-workspace/cl-cms-express-api-clt207`, branch
  `feature/031-v2-generate`. One commit per task, subject `<type>(v2-publish): <TaskID> <summary> (CLT-207)`, body
  `Spec: specs/031-v2-generate/tasks.md#<TaskID>` and `Refs: CLT-207`, plus the `[X]` for the task.
- Scenarios first, seen to fail (Red). `npm run typecheck`, `npm run lint`, `npm run test:coverage` (>= 80%) pass
  before each commit, run one at a time in the gate container. No task touches the database, so `npm run test:db` is
  not needed (run once before the PR as a sanity check).
- Test builders `src/features/v2-publish/__tests__/v2-publish.fixtures.ts` (created in T001, used by all three step
  files): `visibleApp(overrides)` returns a `LanguageApp` that the builder would mark visible (two-tier `ftm` by
  default: packs engine + lang with sizes, an icon at `iconPath(<lang pack id>)`, engine settings with a filled URL,
  `problems: []`, `visible: true`); table rows can set `engine`, `book`, `title`, `order`, `state`, `problem`,
  `visible`, `userType`, `url`; `language(code, fields)` returns the seven `LanguageRecord` fields (status `active`,
  Latin, ltr by default); `snapshot(rows)` assembles a `V2Snapshot` (revision 1, `2026-11-20T09:30:00.000Z` by
  default). The name `v2-publish.snapshot.ts` is reserved for T7's `loadV2Snapshot`.

## Phase 1: User Story 1 - The files to publish come from one function (P1)

- [ ] T001 [US1] Add `generateV2Files` and `isPublishableLanguage`: publish selection, field mapping, validation and
  the generator's own error paths (AC1-AC6, AC8-AC11; FR-001 to FR-010, C-001 to C-003; research R1 to R7, R9 to
  R11). `feat`.
  - **Red first** `src/features/v2-publish/__tests__/v2-publish.generate.feature` + `v2-publish.generate.steps.ts`
    (plus the builders above), one scenario per spec acceptance scenario:
    1. (US1.1) `active` language with 2 visible apps → index entry `appCount: 2`; its file has the 2 app ids in list
       order.
    2. (US1.2) `active` language with an empty app list, and one whose apps are all not visible → no file, not in the
       index.
    3. (US1.3) `draft` and `retired` languages with visible apps → no file, not in the index.
    4. (US1.4) no publishable language (empty snapshot; and only a draft language) → the map has exactly
       `static/v2/index.json`, whose `languages` is `[]`.
    5. (US1.5) one visible app next to three not visible apps (one blocked with problem `missing-icon`, one `off`, one
       `removed`) → only the visible app is written; `appCount: 1`.
    6. (US1.6) RTL: language `arabic`, script `Arabic`, direction `rtl` → index entry has both.
    7. (US1.7) language field mapping (`displayName` → `name`, `displayNameNative` → `nativeName`,
       `languageInEnglishName` → `englishName`, `script`, `direction`, `code`).
    8. (US1.8) three-tier app `crwp:my-family` → `id`, `engine`, `book`, packs `engine, core, lang` with only
       `kind, id, size` (no `version`).
    9. (US1.9) title pass-through: the app list's title is written.
    10. (US1.10) order pass-through: the app list order ("Zebra" before "Apple") is kept.
    11. (US1.11) URL: the app's `url` is the builder's filled URL
        (`https://apps.curiouslearning.org/crwp/?book=my-family&lang=spanish`), no `{` or `}`.
    12. (US1.12, AC10) every icon path matches `^static/icons/[^/]+\.png$`; no text contains
        `https://storage.googleapis.com` or `gs://`; packs have exactly the keys `kind, id, size`.
    13. (US1.13) revision 7 and `2026-11-20T09:30:00.000Z` → index has both; every language file has `revision: 7`;
        every file `schemaVersion: 2`.
    14. (US1.14) languages given as Swahili, Arabic, English (and two with the same English name, codes `b` then `a`)
        → index order by `englishName`, then `code`.
    15. (US1.15, AC11 title and order override) the app list comes from the real `assembleLanguageApps` (public export
        of `@/features/language-apps`) with plain inputs: ftm two-tier and crwp three-tier, an override title on crwp
        and a saved order that puts it first → the language file has that title and order and passes the validator.
    16. (US1.16) `isPublishableLanguage`: outline over (active, 1 visible) → true; (active, 0 visible) → false;
        (draft, 1 visible) → false; (retired, 1 visible) → false.
    17. (US2.1, AC6) `active` language with visible apps and an empty `displayNameNative` → throws `V2GenerateError`
        with `file` `static/v2/index.json` and an issue at `/languages/0/nativeName` (Q4: no fallback).
    18. (US2.4) a visible app with an empty title → `file` `static/v2/languages/<code>.json`, issue `/apps/0/title`.
    19. (US2.5) outline: a visible app with `engine: null`, `engine.url: null`, `engine.userType: null`,
        `icon: null`, a pack with `size: null` → throws naming the language file, `/apps/<i>/<field>` and the app id.
    20. (C-003, AC1) every non-test source in `src/features/v2-publish/` imports only `@/features/v2-format`,
        `@/features/language-apps`, `@/features/languages` or `./…`, and none mentions `Date`, `fetch`,
        `process.env`, `@/shared/db` or `Repository`.
  - **Change**:
    - `src/features/v2-publish/v2-publish.types.ts`: `V2SnapshotLanguageFields` (`Pick<LanguageRecord, …>`),
      `V2SnapshotLanguage`, `V2Snapshot`, `V2Files` (data-model.md).
    - `src/features/v2-publish/v2-publish.errors.ts`: `V2GenerateError` (`file`, `issues`, message format of R8).
    - `src/features/v2-publish/v2-publish.generate.ts`: `isPublishableLanguage(entry)` (R5) and
      `generateV2Files(snapshot, validator = createV2Validator())`: destructure the language fields with a one-line
      comment saying why (the live-version guard flags any `.status` text; this is the language's status, R10), the
      publish rule, `toV2App` with explicit null checks that throw `V2GenerateError` (R7), object literals in the
      example key order (R4), local code-unit comparator (R6), `languagePath` / `indexPath` keys, validate the
      language files then the index and throw on the first failing one (R8), build the map (language files in index
      order, then the index).
    - `src/features/v2-publish/index.ts`: exports per contracts/v2-generate.md, header comment naming spec 031.
    - `src/features/language-apps/language-apps.live-version.ts`: add `'src/features/v2-publish'` to
      `LIVE_VERSION_GUARDED_FOLDERS` (and update its doc comment); `language-apps.live-version.feature`: add
      `And the guarded folders should include "src/features/v2-publish"` (the existing guard scenario then also scans
      the new folder and must pass). No new guard example row.
  - **Check**: the architecture test passes (the new folder has `index.ts`; only public imports).

## Phase 2: User Story 2 - The function never returns an invalid file (P1)

- [ ] T002 [US2] Check the snapshot before building paths; pin the error message, the injected validator and
  no-mutation (AC6; FR-006, FR-007, C-002; research R8). `feat`.
  - **Red first** `src/features/v2-publish/__tests__/v2-publish.errors.feature` + `v2-publish.errors.steps.ts`:
    1. (US2.6) a language code that is not a slug (`Spanish`, `es/../x`) → `V2GenerateError` with `file`
       `static/v2/index.json`, an issue at `/languages` naming the code (never a plain `Error` from `languagePath`).
    2. (US2.6) the same code twice (one `active`, one `draft`) → `file` `static/v2/index.json`, issue `/languages`
       naming the code.
    3. (US2.6) a language whose code differs from its app list's `langCode` → `file`
       `static/v2/languages/<code>.json`, issue `/langCode` naming both codes.
    4. (US2.2, US2.3) outline over a snapshot with no publishable language: revision `0` → `file` `static/v2/index.json`,
       `/revision`; publish time `2026-11-20T09:30:00+02:00` → `/publishedAt`; `2026-02-30T09:30:00.000Z` →
       `/publishedAt`. Plus a row: revision `0` with one published language `es` → `file`
       `static/v2/languages/es.json`, `/revision`.
    5. (US2.9) the error message starts with `Invalid v2 file <file>:` and lists every issue as `<path> <message>`;
       `error.file` and `error.issues` hold the same data; `error.name` is `V2GenerateError`.
    6. (US2.7) a failing language file and a failing index in one snapshot → the error names the language file (first
       in output order).
    7. (C-002) a passed-in validator is used: a fake validator that refuses every index → the error carries the fake's
       issue.
    8. (US2.8) the snapshot is not mutated by a call, valid or throwing (deep-equal to a copy taken before).
  - **Change**: `v2-publish.generate.ts`: the snapshot checks of R8 in order (slug with `SLUG_PATTERN` from
    `@/features/v2-format`, duplicates, code vs `langCode`) before any path is built; `v2-publish.errors.ts` if the
    message format needs it.

## Phase 3: User Story 3 - Same input, same bytes (P1)

- [ ] T003 [US3] Lock byte-identical output and reproduce the spec 026 examples (AC7; FR-009; research R3, R4).
  `test`: locks behaviour delivered in T001; a failure here means a fix in this commit (type becomes `feat`).
  - **Red first** `src/features/v2-publish/__tests__/v2-publish.determinism.feature` +
    `v2-publish.determinism.steps.ts`:
    1. (US3.1) the same snapshot generated twice → same map keys in the same order, identical texts.
    2. (US3.2) the snapshot's languages reversed and shuffled → output identical to the original.
    3. (US3.3) golden: a snapshot that describes the spec 026 examples (revision 42, `2026-11-13T10:00:00.000Z`;
       `arabic` rtl/Arabic with the ftm app; `spanish` with ftm and `crwp:my-family`, ids, sizes, icons and URLs as in
       the examples) → the map keys are `static/v2/languages/arabic.json`, `static/v2/languages/spanish.json`,
       `static/v2/index.json`; each parsed file deep-equals its parsed example (so a failure shows the differing
       field), and each text equals `JSON.stringify(JSON.parse(<example file>))`. The examples folder
       (`src/features/v2-format/examples/`) is one constant, commented "if the spec 026 examples change, update the
       golden snapshot in the same commit".
    4. (US3.4) every text is compact (no newline, no indentation) and `JSON.parse` + `JSON.stringify` returns the same
       text.

## Dependencies

- T001 → T002 → T003 (same files; run in order). No task depends on another repository.

## Before the PR (not tasks)

- QA agent pass (spec acceptance criteria, gates, commit hygiene); its findings become new tasks T004+.
