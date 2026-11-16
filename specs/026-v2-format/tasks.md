# Tasks: v2 device file format

**Jira**: [CLT-202](https://curiouslearning.atlassian.net/browse/CLT-202)

**Input**: [spec.md](spec.md), [plan.md](plan.md), [research.md](research.md), [data-model.md](data-model.md),
[contracts/](contracts/), [quickstart.md](quickstart.md)

One commit per task (constitution VIII), subject `feat(v2-format): <TaskID> <summary> (CLT-202)`, body
`Spec: specs/026-v2-format/tasks.md#<TaskID>` and the trailer `Refs: CLT-202`. `npm run typecheck`, `npm run lint`
and the scenarios pass before each commit. Scenarios are written first and seen to fail (Red) inside each task. No
scenario of this feature needs a database or Docker.

## Phase 1: Path rules

- [X] T001 [US3] Path rules and app key/id (FR-008, AC6, AC8).
  - **Red first**: `src/features/v2-format/__tests__/v2-format.paths.feature`: the five paths for `spanish` and a
    UUID; `packFilePath` drops a leading `/` and keeps sub-folders; ids/codes `""`, `a/b`, `..`, `.x` throw; file
    paths `""`, `/`, `a/../b`, `./a`, `a//b`, `a\b` throw; `appKey`/`appId` with and without a book.
  - **Add**: `v2-format.paths.ts`, `index.ts` exporting it.

## Phase 2: Schemas, types, examples, validator

- [X] T002 [US1] JSON Schemas, types, examples and validator (FR-001..FR-005, FR-007, FR-009..FR-011, FR-013;
  AC1-AC5, AC7, AC9-AC12).
  - **Red first**: `v2-format.schema.feature`: each example passes its schema; removing `title` from an app names
    `title` and `/apps/0`; removing `icon` names `icon`; removing `languages` names it; an extra field names it (also in
    a nested pack); `schemaVersion: 3`, `revision: 0`, `publishedAt` with `+02:00`, `appCount: 0`, `direction: "ttb"`,
    `orientation: "sideways"`, `userType: "teacher"`, pack kind `"runtime"`, `icon.path` as a full URL, `url` as a
    bucket-relative path, `url` with `{lang}` left, an `engine` or `book` with `:`; tier rules (two-tier + core, book
    app without core, two `lang` packs); the pack manifest without `sha256` on a file; the descriptions state the
    reader rule, the versioning rule, the id definition (opaque, never parsed) and the icon fallback.
  - **Add**: `schema/*.schema.json`, `v2-format.types.ts`, `v2-format.validate.ts` (`createV2Validator`),
    `examples/**`, index exports.

- [X] T003 [US2] Writer checks: language order and app id (FR-002, FR-006).
  - **Red first**: `v2-format.writer.feature`: an index with Spanish before Arabic fails naming `/languages/1`; equal
    `englishName` sorted by code passes, unsorted fails; an app id `ftm::french` in the Spanish file fails naming
    `/apps/0/id`; `crwp::spanish` for a book app fails; the examples still pass.
  - **Add**: the checks in `v2-format.validate.ts` (after the schema passes).

## Phase 3: Drift

- [X] T004 [US4] Types tested against the schema (FR-012, AC13).
  - **Red first**: `v2-format.drift.feature`: for each of the 8 objects, property names, `required`, JSON types and
    enums equal the TypeScript side; a deliberately wrong shape is reported (the comparison function is tested on a
    mismatch).
  - **Add**: `__tests__/v2-format.drift.steps.ts` with `ShapeOf<T>` constants and the comparison.

## Phase 4: QA hardening

- [X] T005 Harden schemas and helpers after QA (FR-008, AC8; QA defects on CLT-202).
  - **Red first**: `v2-format.schema.feature`: pack manifest `files[].path` / `indexRel` with `..`, `.`, `...`, an
    empty segment, a leading `/`, a `\`, a control character, `?` or `#`, and `itemId` `../x`, fail; `publishedAt`
    `2026-13-45T99:99:99Z`, hour 24, minute 60, day 00, `02-30`, `04-31` fail; `revision: 0` in the language file
    fails; empty `languages[]` / `apps[]`, a leap day and safe paths pass; a missing `book` is the only issue reported.
    `v2-format.writer.feature`: a language code twice (not adjacent) and an app twice (not adjacent) fail naming the
    duplicate; `Zulu` sorts before `afrikaans`. `v2-format.paths.feature`: `languagePath("Spanish")` throws; `appKey`
    / `appId` with `:`, uppercase or empty parts throw; `packFilePath` with a control character, `?`, `#` or `...`
    throws. `v2-format.drift.feature`: the schema patterns equal the path helpers' pattern constants.
  - **Change**: `schema/pack-manifest.schema.json` (`$defs/filePath`, `$defs/itemId`), `schema/index.schema.json`
    (`publishedAt` ranges), `schema/language.schema.json` (tier rule only when `book` is present),
    `v2-format.validate.ts` (duplicates, real day), `v2-format.paths.ts` (shared patterns, slug checks), `index.ts`.

## Dependencies

T001 → T002 → T003 → T004 → T005 (sequential; each touches `index.ts` or the validator).
