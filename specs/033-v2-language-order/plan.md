# Implementation Plan: Sort the language list alphabetically (ignore case and accents)

**Branch**: `feature/033-v2-language-order` | **Date**: 2026-11-23 | **Spec**: [spec.md](spec.md)

**Jira**: [CLT-264](https://curiouslearning.atlassian.net/browse/CLT-264)

**Input**: Feature specification from `specs/033-v2-language-order/spec.md`.

## Summary

Add one exported comparison, `compareIndexLanguages`, in `src/features/v2-format/v2-format.order.ts`: `englishName`
with `Intl.Collator('en', { sensitivity: 'base' })`, then `code` by code unit. The spec 026 validator's order check and
the spec 031 generator's sort both use it; their two private code-unit comparators are deleted. The index schema's
description and the spec 026 documents state the new rule. No field, path, route, table or migration changes.

## Technical Context

**Language/Version**: TypeScript (strict), Node.js ≥ 22, ES modules

**Primary Dependencies**: none new. `Intl.Collator` is part of the runtime (full ICU in Node 22).

**Storage**: N/A

**Testing**: Jest + jest-cucumber (Gherkin `.feature` + `*.steps.ts`), `npm run test:coverage` ≥ 80%

**Target Platform**: the API server process (publish, and later preview)

**Project Type**: web service (in-process library features, no HTTP surface)

**Performance Goals**: one sort of tens of languages per publish; the collator is created once per process

**Constraints**: same order on every machine; the validator and the generator cannot disagree; output for the existing
examples stays byte-identical

**Scale/Scope**: ~15 lines of source, one new Gherkin feature, two edited ones

## Constitution Check

*GATE: Must pass before Phase 0 research. Re-check after Phase 1 design.*

| Principle | Check |
| --- | --- |
| I. Feature-driven | The rule is a new file of `v2-format`, exported through its `index.ts`. `v2-publish` uses it through `@/features/v2-format` only. ✅ |
| II. Strict types | The comparison takes `Pick<V2IndexLanguage, 'englishName' \| 'code'>`; no `any`, no `!`. ✅ |
| III. BDD, test-first | `v2-format.order.feature` (new) and the edited writer and generate features are written first and seen to fail. No `api.feature` / `repository.feature`: neither feature has routes or a repository (same recorded deviation as specs 026 and 031). ✅ |
| IV. Validated boundaries | The validator keeps refusing an unordered index with the same issue shape. No HTTP boundary changes. ✅ |
| V. Persistence | No table, no repository, no migration. ✅ |
| VI. Green build | typecheck, lint, test:coverage and test:db at every task commit. ✅ |
| VII. Simplicity | One function, one module-level collator, no new dependency; two private copies removed. ✅ |
| VIII. Atomic commits | 2 tasks, each green on its own (see tasks.md). The validator and the generator switch in the same commit: switching one alone would make publishing fail for mixed-case names. ✅ |

Re-check after design: unchanged.

## Project Structure

### Documentation (this feature)

```text
specs/033-v2-language-order/
├── spec.md
├── plan.md
├── research.md
├── quickstart.md
├── checklists/
│   └── requirements.md
└── tasks.md
```

No `data-model.md` (no entity changes) and no `contracts/` (the contract is spec 026's
`contracts/v2-format.md`, edited in T002).

### Source Code (repository root)

```text
src/features/v2-format/
  v2-format.order.ts                 # NEW: compareIndexLanguages (the one order rule)
  index.ts                           # + export compareIndexLanguages
  v2-format.validate.ts              # languageOrder uses it; private `compare` removed; new message
  schema/index.schema.json           # `languages` description states the rule
  __tests__/
    v2-format.order.feature          # NEW: mixed case, accents, equal names, fixed locale, sorted list is valid
    v2-format.order.steps.ts         # NEW
    v2-format.writer.feature         # the code-unit scenario flips; accent and same-name scenarios added
    v2-format.writer.steps.ts

src/features/v2-publish/
  v2-publish.generate.ts             # sorts with compareIndexLanguages; `compare` / `byIndexOrder` removed
  __tests__/
    v2-publish.generate.feature      # + mixed case, accents, names equal but for case; one rule (source check)
    v2-publish.generate.steps.ts
    v2-publish.determinism.feature   # golden scenario unchanged (still green); wording names spec 033

specs/026-v2-format/{spec,research,data-model}.md, contracts/v2-format.md   # the rule's text and examples (T002)
specs/031-v2-generate/{spec,research,plan,data-model}.md, contracts/v2-generate.md  # notes pointing to spec 033 (T002)
```

**Structure Decision**: the rule belongs to the format (research R2). No new feature folder.

## Complexity Tracking

| Deviation | Why | Simpler alternative rejected because |
| --- | --- | --- |
| No `api.feature` / `repository.feature` for the touched features | They have no route and no repository | Nothing to test through HTTP or a database |
