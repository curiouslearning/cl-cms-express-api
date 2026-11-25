# Research: Generate the v2 files (spec 031, CLT-207)

Q1 to Q4 are resolved by the TL (spec "Questions resolved by the TL"); the decisions below follow those answers.

## R0. Facts checked in the code (2026-11-20)

- **URL (AC9)**: the engine record's `urlTemplate` is filled by the spec 029 builder (`fillUrl` in
  `language-apps.assemble.ts`: `{lang}` → language code, `{book}` → book slug) and given as `app.engine.url`; an app
  whose template cannot be filled is not visible (problem `invalid-engine-settings`). `fillUrl` does not URL-encode.
- **No encoding needed (Q3)**: the v2 schema pattern `^[a-z0-9][a-z0-9-]*$` (`SLUG_PATTERN`) applies to `langCode`,
  `engine` and `book`; `languagePath()` and the validator's app-id check (`appId()`) throw on anything else. So a value
  that would change under URL-encoding can never be published.
- **Blocked / switched off in T5 output**: `visible: false` with a non-empty `problems` list (blocked) or with `state`
  `off` / `removed` (switched off). The generator only reads `visible`.
- **Three-tier in T5 output**: `bookSlug` not null and `packs` = `engine`, `core`, `lang` in that order; the v2 schema
  checks the tiers (spec 026 US1 scenario 6).
- **Overrides**: `app.title` is the override title when set (else the default); `apps` is already in list order
  (spec 029 FR-008, `byListOrder`).
- **Packs**: `ChosenPack` is `{ kind, id, version, size: number | null }`; a visible app never has a null size (spec
  029 R16). `version` is not a v2 field.
- **Icon (AC10)**: `app.icon.path` is built with `iconPath()` (`static/icons/<lang pack id>.png`, relative to the
  bucket base URL). Readers find pack files with `packManifestPath(id)`. No bucket URL is written (spec 026 D3).
- **AC8**: only `index.json` has `publishedAt`; the language file has `revision` and `additionalProperties: false`.
- **Language fields**: `LanguageRecord` (`src/features/languages/languages.repository.ts`, the table row) has `code`,
  `displayName`, `displayNameNative`, `languageInEnglishName`, `script` (`Latin` | `Bengali` | `Arabic`),
  `direction` (`ltr` | `rtl`), `status` (`draft` | `active` | `retired`).
- **Native name (Q4)**: `languages.service.ts` create writes `input.displayNameNative || input.displayName`, and update
  ignores an empty `displayNameNative`. An empty native name exists only in legacy rows or rows written straight to the
  database; the v2 schema requires `nativeName` minLength 1.
- **Index order**: `englishName`, then `code`, plain code-unit order (replaced by spec 033: alphabetical, ignoring
  case and accents); the T1 validator refuses any other order
  (spec 026 R5).
- **Validator**: `createV2Validator()` returns `index(data)` / `languageFile(data)` →
  `{ valid: true, value } | { valid: false, issues: [{ path, message }] }` (JSON Pointer paths). The pack store
  (`content-items.packs.ts`) takes `deps.validator ?? createV2Validator()` and writes compact `JSON.stringify` output.
- **Version choice**: `pickLiveVersion` (spec 029) already chose; spec 029 asks T6 to join
  `LIVE_VERSION_GUARDED_FOLDERS`.

## R1. Location: a new feature folder `src/features/v2-publish/` (Q1, resolved)

- **Decision**: `src/features/v2-publish/` with `index.ts`, `v2-publish.types.ts`, `v2-publish.errors.ts`,
  `v2-publish.generate.ts` and `__tests__/`. No routes, repository or schema now (like `v2-format`). T7 (CLT-209) adds
  `v2-publish.snapshot.ts` (`loadV2Snapshot`), its service, revision store and bucket writes here.
- **Rationale**: the generator combines three features (languages, language-apps, v2-format); spec 029 keeps the app
  list builder free of language status. Dependencies point one way: `v2-publish` → `language-apps` → `v2-format`.

## R2. Input: the snapshot types reuse the public types of other features

- **Decision**:
  ```ts
  type V2SnapshotLanguageFields = Pick<LanguageRecord, 'code' | 'status' | 'displayName' | 'displayNameNative' |
    'languageInEnglishName' | 'script' | 'direction'>;     // LanguageRecord from '@/features/languages'
  interface V2SnapshotLanguage { language: V2SnapshotLanguageFields; apps: LanguageAppList }   // from language-apps
  interface V2Snapshot { revision: number; publishedAt: string; languages: readonly V2SnapshotLanguage[] }
  ```
- **Rationale**: no hand-duplicated shapes (constitution II). The stored row is what T7 reads
  (`languages.findAll()`), so rows pass straight in; `Pick` keeps the input small for tests and the preview.

## R3. Output: an ordered `ReadonlyMap<string, string>`

- **Decision**: `type V2Files = ReadonlyMap<string, string>`; entries: language files in index order, then
  `index.json`. Keys built with `languagePath(code)` and `indexPath()`. The keys are the full published set.
- **Rationale**: "a map of bucket path → JSON text" (AC1). The fixed order is part of the determinism check (AC7) and
  only that; T7 decides write order and what to do with stale `languages/*.json` that are not keys.

## R4. Text format: compact `JSON.stringify`, keys in the spec 026 examples' order

- **Decision**: each file is `JSON.stringify(value)` of an object literal built field by field in the example order
  (index: `schemaVersion, revision, publishedAt, languages`; language entry: `code, name, nativeName, englishName,
  script, direction, appCount`; language file: `schemaVersion, revision, langCode, apps`; app: `id, engine, book,
  title, url, orientation, userType, cacheable, icon, packs`; icon: `path, size, sha256`; pack: `kind, id, size`).
  No indentation, no trailing newline.
- **Rationale**: pack manifests are compact; building literals (never spreading input objects) fixes the key order and
  keeps extra fields (e.g. `ChosenPack.version`) out.
- **Golden test**: a snapshot describing the spec 026 examples gives exactly `JSON.stringify(JSON.parse(<example>))`
  for each file; the test also compares the parsed JSON deeply so a failure shows the differing field. The examples
  folder path is one constant with the comment "if the spec 026 examples change, update the golden snapshot in the
  same commit".

## R5. Which languages and apps are published (D5)

- **Decision**: `isPublishableLanguage(entry)` = language status `active` and at least one app with `visible === true`
  (exported). Its apps = `apps.apps.filter((app) => app.visible)`, in the given order; `appCount` = their number (not
  `apps.visibleCount`, so the count always equals the file).

## R6. Language order in `index.json`

- **Decision** (replaced by spec 033, see the last point): sort by `englishName`, then `code`, with a plain code-unit
  comparison (`a < b`), the validator's rule.
  The comparator is local; the validator catches drift. (`compareText` from `@/shared/data/collation` is
  locale-aware and would be refused.) Q5 asks Miguel whether this order is right for learners.
- **Replaced by spec 033 (CLT-264)**: the generator now sorts with the format's exported `compareIndexLanguages`
  (alphabetical, ignoring case and accents), and has no comparator of its own.

## R7. Mapping a visible app (and refusing a broken one)

- **Decision**: `toV2App(app, file, i)` maps the fields of FR-005. If `app.engine`, `app.engine.url`,
  `app.engine.userType` or `app.icon` is null, or a pack's `size` is null, it throws `V2GenerateError` with `file` =
  the language file and an issue at `/apps/<i>/<field>` naming the app id. The spec 029 builder never marks such an
  app visible; the check makes the types sound without non-null assertions.
- **URL (Q3)**: `url = app.engine.url` unchanged (R0: no encoding needed).

## R8. Snapshot checks, validation and the error (AC6)

- **Snapshot checks, in this order, before any path is built**:
  1. every `language.code` matches `SLUG_PATTERN` (exported by `v2-format`); else `V2GenerateError` with `file` =
     `indexPath()` and an issue at `/languages` naming the code (so `languagePath()` never throws a plain `Error`);
  2. a code listed twice (any status) → `file` = `indexPath()`, issue at `/languages` naming the code;
  3. `language.code !== apps.langCode` → `file` = `languagePath(code)`, issue at `/langCode` naming both codes.
- **Validation**: build each language file, validate it (`validator.languageFile`), then the index
  (`validator.index`). The first failing file in output order throws `V2GenerateError` with all its issues. Message:
  `Invalid v2 file <file>: <path> <message>[; <path> <message>…]`.
- **Error class**: `V2GenerateError extends Error` with readonly `file: string`, `issues: readonly V2Issue[]`,
  `name = 'V2GenerateError'`. Not an `AppError`; T7 maps it (plan Hand-offs).
- **Validator injection**: `generateV2Files(snapshot, validator = createV2Validator())`.
- **Native name (Q4)**: no fallback; an empty `displayNameNative` reaches the validator and throws at
  `/languages/<i>/nativeName`.
- **Revision 0**: language files are validated first, so with a publishable language the error names that language
  file (`/revision`); with none, the index (`/revision`).

## R9. revision / publishedAt (AC8, Q2)

- **Decision**: taken as given; written to `index.json` (`revision`, `publishedAt`) and every language file
  (`revision`). Their format is checked by the schema (`revision` ≥ 1, ISO 8601 UTC, real day).

## R10. Live-version guard

- **Decision**: add `'src/features/v2-publish'` to `LIVE_VERSION_GUARDED_FOLDERS` and a line to the guard scenario
  (`the guarded folders should include "src/features/v2-publish"`), as spec 029's hand-off asks.
- **Catch**: the guard's first rule is the plain regex `/\.status\b/` (in `language-apps.live-version.steps.ts`), so
  `language.status === 'active'` would be flagged although it reads a **language** status. The generator takes the
  language fields by destructuring (`const { status } = entry.language`), with a one-line comment there saying why
  (the live-version guard flags any `.status` text; this is the language's status, not a pack's). No guard example row
  is added; tightening the guard is out of scope.

## R11. Tests

- One Gherkin feature per user story in `src/features/v2-publish/__tests__/`: `v2-publish.generate.feature` (US1 and
  the generator's own error paths), `v2-publish.errors.feature` (snapshot checks, message, injection, no mutation),
  `v2-publish.determinism.feature` (US3), with `*.steps.ts`.
- Test builders in `__tests__/v2-publish.fixtures.ts` (repo convention: `<feature>.fixtures.ts`; not a `*.steps.ts`,
  so Jest does not run it alone; the name leaves `v2-publish.snapshot.ts` free for T7's `loadV2Snapshot`).
- US1.15 builds the app list with the real `assembleLanguageApps` (public export of `@/features/language-apps`).
- AC1 check (C-003): a scenario reads every non-test source in `src/features/v2-publish/` and asserts its imports are
  only `@/features/v2-format`, `@/features/language-apps`, `@/features/languages` or `./…`, and that no source
  mentions `Date`, `fetch`, `process.env`, `@/shared/db` or `Repository`. The existing architecture test already
  forbids reaching into other features' internals.
- No API or repository scenarios: no route and no repository (plan Complexity Tracking).
