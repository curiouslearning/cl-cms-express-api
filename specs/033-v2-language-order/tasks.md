# Tasks: Sort the language list alphabetically (ignore case and accents)

**Jira**: [CLT-264](https://curiouslearning.atlassian.net/browse/CLT-264)

**Input**: [spec.md](spec.md), [plan.md](plan.md), [research.md](research.md), [quickstart.md](quickstart.md)

**Tests**: MANDATORY (constitution Principle III). Each task carries the Gherkin scenarios and step definitions that
cover its code; no task commits failing scenarios.

2 task commits (T001, T002), then T003 from the QA and code review pass (2026-11-23). One pull request.

- All tasks: `cl-cms-express-api`, branch `feature/033-v2-language-order`. One commit per task, subject
  `<type>(v2-format): <TaskID> <summary> (CLT-264)`, body `Spec: specs/033-v2-language-order/tasks.md#<TaskID>` and
  `Refs: CLT-264`, plus the `[X]` for the task.
- Scenarios first, seen to fail (Red). `npm run typecheck`, `npm run lint`, `npm run test:coverage` (>= 80%) and
  `npm run test:db` pass before each commit, run one at a time in the gate container (`env.README.md`, "Local
  Postgres").

## AC traceability

| AC | Spec | Tasks |
| --- | --- | --- |
| 1 alphabetical by `englishName`, case and accents ignored, code breaks ties | US1.1-4, US2.1-5, FR-001 to FR-003 | T001 |
| 2 same order on every machine, fixed comparison | US3.3, FR-004, C-001, C-002 | T001 |
| 3 validator and generator use the same comparison | US3.1-2, FR-005 to FR-007 | T001 |
| 4 spec 026 rule and examples, CLT-207 golden test | US1.6, FR-008 | T001 (schema description, golden), T002 (documents) |
| 5 tests: mixed case, É and Ö, same `englishName` | FR-009 | T001 |

## Phase 1: User Stories 1 to 3 - one alphabetical order rule (P1)

- [X] T001 [US1] [US2] [US3] Add `compareIndexLanguages` and use it in the validator and the generator (AC1, AC2,
  AC3, AC5, and the code part of AC4; FR-001 to FR-010; research R1 to R5). `feat`.
  - **Red first**
    1. `src/features/v2-format/__tests__/v2-format.order.feature` + `v2-format.order.steps.ts` (new):
       - outline (US1.1, US1.2, edge cases): sorting a shuffled list of `code:englishName` gives the expected order:
         `Zulu, isiZulu, afrikaans, English` → `afrikaans, English, isiZulu, Zulu`; `Zulu, Éwé, Öömrang, Oromo,
         English` → `English, Éwé, Öömrang, Oromo, Zulu`; `Old English, Ol Chiki, Odia, O'odham` → `O'odham, Odia,
         Ol Chiki, Old English`; a Greek name after the Latin names.
       - outline (FR-002, FR-003): two names compare as the same name, so the code decides: `Zulu`/`zulu`,
         `Éwé`/`Ewe`, `Twin`/`Twin`, combining accent / precomposed letter.
       - (US3.3, C-002) the comparison uses the `en` collation whatever the process locale: the collator resolves to
         `en`, and comparing `I`, `i` and dotless `ı` gives the English result.
       - (US3.1) a shuffled list sorted with the rule is accepted by the validator.
    2. `src/features/v2-format/__tests__/v2-format.writer.feature` + steps (edit):
       - replace "English names sort in code-unit order…" by (US2.1) `af:afrikaans, zu:Zulu` valid and `zu:Zulu,
         af:afrikaans` refused at `/languages/1`.
       - add (US2.2, US2.3) `en:English, ee:Éwé, zu:Zulu` valid; `en:English, zu:Zulu, ee:Éwé` refused at
         `/languages/2`; `or:Odia, frr:Öömrang, om:Oromo` valid.
       - add (US2.5) `zu-a:zulu, zu-b:Zulu` valid; `zu-b:Zulu, zu-a:zulu` refused at `/languages/1`.
       - every order failure matches the new message "sorted by englishName (ignoring case and accents), then code".
    3. `src/features/v2-publish/__tests__/v2-publish.generate.feature` + steps (edit):
       - add (US1.1, US1.2) languages `zu:Zulu, xh:isiZulu, af:afrikaans, en:English, ee:Éwé, frr:Öömrang, om:Oromo`
         → the index lists `af, en, ee, xh, frr, om, zu` and the language files come in that order.
       - add (US1.4) `zu-b:Zulu, zu-a:zulu` → `zu-a, zu-b`.
       - add (US3.2, AC3) the generator's source defines no comparison of its own and sorts with
         `compareIndexLanguages`.
       - the existing US1.14 scenario (Twin `a`, `b`) and the golden scenario (US1.6) stay green unchanged.
  - **Green**
    - `src/features/v2-format/v2-format.order.ts`: module-level `Intl.Collator('en', { sensitivity: 'base' })`;
      `compareIndexLanguages(a, b)` = collator on `englishName`, then code units on `code`.
    - `src/features/v2-format/index.ts`: export it.
    - `src/features/v2-format/v2-format.validate.ts`: `languageOrder` uses it (`>= 0` is out of place); delete
      `compare`; new message.
    - `src/features/v2-format/schema/index.schema.json`: `languages` description "sorted by englishName (ignoring
      case and accents), then code".
    - `src/features/v2-publish/v2-publish.generate.ts`: sort with `compareIndexLanguages`; delete `compare` and
      `byIndexOrder`.
    - `src/features/v2-publish/__tests__/v2-publish.determinism.feature`: the golden scenario's text names the spec
      033 order (no step change).
  - **Done when**: the three features are green, every other suite is unchanged and green, the four gates pass.

## Phase 2: Documents

- [X] T002 [US3] State the new rule where the old one is written (AC4; FR-008; research R5). `docs`.
  - `specs/026-v2-format/spec.md` (US2 scenarios 1 and 3, Key Entities), `research.md` (R5), `data-model.md`,
    `contracts/v2-format.md`: the rule becomes "by `englishName` ignoring case and accents, then `code`", the worked
    example becomes "`afrikaans` sorts before `Zulu`, `Éwé` with the E names", each with "(spec 033, CLT-264)".
  - `specs/031-v2-generate/spec.md` (Q5 resolved by CLT-264; FR-009), `research.md`, `plan.md`, `data-model.md`,
    `contracts/v2-generate.md`: a short note that the code-unit comparison was replaced by spec 033; the history of
    the merged feature is not rewritten.
  - No code and no test changes; the gates are run all the same.
  - **Done when**: `grep -rn "code-unit\|code unit" specs/026-v2-format specs/031-v2-generate src/features/v2-format
    src/features/v2-publish` finds only lines that name spec 033 or the `code` tie-break.

## Phase 3: QA and code review findings (2026-11-23)

Independent QA and code review found no defect; these are the places that still stated the old rule or overstated the
new one.

- [X] T003 [US3] State the rule in the two places the review found, and say exactly what the comparison ignores
  (FR-008, C-001). `fix`.
  - `src/features/v2-format/schema/index.schema.json`: the top-level description (line 5) still said "sorted by
    englishName, then code".
  - `src/features/v2-format/v2-format.types.ts`: the `V2Index` comment names `compareIndexLanguages`.
  - `src/features/v2-format/v2-format.order.ts`: the comment says the order depends on the runtime's ICU data (pinned by
    the image), not "the same on every machine", lists what base strength also treats as equal, and points to the
    shared `textCollator`.
  - `src/features/v2-format/__tests__/v2-format.order.feature`: one more same-name row, `Straße` / `Strasse`, pinning
    that behaviour.
  - `specs/026-v2-format/spec.md` (clarification "Order of `languages[]`"), `specs/031-v2-generate/research.md` (R6
    decision), `specs/033-v2-language-order/spec.md` (C-001): wording.
