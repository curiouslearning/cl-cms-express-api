# Research: Generate the v2 files (spec 031, CLT-207)

All decisions below follow the recommended answers to Q1 to Q4 in [spec.md](spec.md). If Miguel picks another answer,
the affected decision is named in each item.

## R1. Location: a new feature folder `src/features/v2-publish/` (Q1)

- **Decision**: `src/features/v2-publish/` with `index.ts`, `v2-publish.types.ts`, `v2-publish.generate.ts`,
  `v2-publish.errors.ts` and `__tests__/`. No routes, repository or schema now (like `v2-format`). T7 (CLT-209) adds
  its service, revision store and bucket writes here.
- **Rationale**: the generator combines three features (languages, language-apps, v2-format); spec 029 keeps the app
  list builder free of language status ("status is T6's job"). A publish feature that depends on all three keeps every
  dependency pointing one way: `v2-publish` → `language-apps` → `v2-format`. The architecture test only needs an
  `index.ts`.
- **Alternative (if Q1 = language-apps)**: `src/features/language-apps/language-apps.generate.ts`, exported from the
  language-apps `index.ts`; language-apps would then import a type from `@/features/languages`. Tasks change only in
  paths, and T001 would not touch `LIVE_VERSION_GUARDED_FOLDERS`.

## R2. Input: the snapshot types reuse the public types of other features

- **Decision**:
  ```ts
  type V2SnapshotLanguageFields = Pick<Language, 'code' | 'status' | 'displayName' | 'displayNameNative' |
    'languageInEnglishName' | 'script' | 'direction'>;            // Language from '@/features/languages'
  interface V2SnapshotLanguage { language: V2SnapshotLanguageFields; apps: LanguageAppList }   // from language-apps
  interface V2Snapshot { revision: number; publishedAt: string; languages: readonly V2SnapshotLanguage[] }
  ```
- **Rationale**: no hand-duplicated shapes (constitution II). `LanguageRecord` (the row) has the same seven fields, so
  T7 can pass rows straight from the repository. `Pick` keeps the input small so tests and the preview build it easily.
- **Alternatives**: the whole `Language` (rejected: forces callers to compute counts and transitions they do not need).

## R3. Output: an ordered `ReadonlyMap<string, string>`

- **Decision**: `type V2Files = ReadonlyMap<string, string>`; entries in a fixed order: the language files in
  `index.json` order, then `index.json` last. Keys built with `languagePath(code)` and `indexPath()`.
- **Rationale**: "a map of bucket path → JSON text" (AC1). A `Map` keeps insertion order, so the order is part of the
  determinism check (AC7). Index last mirrors the safe write order (languages before the index that points to them);
  T7 still owns the actual write order.
- **Alternatives**: a plain object (rejected: key order of objects with path-like keys is insertion order too, but a
  `Map` states the intent and has no prototype keys).

## R4. Text format: compact `JSON.stringify`, keys in the spec 026 examples' order

- **Decision**: each file is `JSON.stringify(value)` of an object literal built field by field in the example order
  (index: `schemaVersion, revision, publishedAt, languages`; language entry: `code, name, nativeName, englishName,
  script, direction, appCount`; language file: `schemaVersion, revision, langCode, apps`; app: `id, engine, book,
  title, url, orientation, userType, cacheable, icon, packs`; icon: `path, size, sha256`; pack: `kind, id, size`).
  No indentation, no trailing newline.
- **Rationale**: the pack manifests (spec 028, `content-items.packs.ts`) are written compact; devices do not need
  whitespace; building literals (never spreading input objects) makes the key order fixed and guarantees no extra
  field leaks (e.g. `ChosenPack.version`).
- **Golden test**: a snapshot that describes the spec 026 examples gives exactly
  `JSON.stringify(JSON.parse(<example file>))` for each file.

## R5. Which languages and apps are published (D5)

- **Decision**: a language is published when `language.status === 'active'` and at least one app has
  `visible === true`. Its apps = `apps.apps.filter((app) => app.visible)`, in the given order; `appCount` = their
  number (not `apps.visibleCount`, so the count always equals the file).
- **Rationale**: spec 029 makes `visible` the single publish rule; the generator adds only the language-status rule.

## R6. Language order in `index.json`

- **Decision**: sort the published languages by `englishName`, then `code`, with a plain code-unit comparison (`a < b`),
  the same rule the T1 validator checks. The comparator is local to the generator; the validator catches any drift.
- **Alternatives**: export the comparator from `v2-format` (rejected for now: a T1 change for one line; the validator
  already guarantees agreement). `compareText` from `@/shared/data/collation` (rejected: a different, locale-aware
  order the validator would refuse).

## R7. Mapping a visible app (and refusing a broken one)

- **Decision**: `toV2App(app, file)` maps the fields of FR-005. If `app.engine` is null, `app.engine.url` or
  `app.engine.userType` is null, `app.icon` is null, or a pack's `size` is null, it throws
  `V2GenerateError` naming the language file and the app id (`apps[i]` / `<appId>`) and the missing field. The spec
  029 builder never marks such an app visible; this check makes the types sound without non-null assertions.
- **URL (Q3)**: `url = app.engine.url` unchanged. All template values are slugs, so URL-encoding is the identity.
  If Q3 = "encode", the change belongs in `fillUrl` (spec 029), not here.

## R8. Validation and the error (AC6)

- **Decision**: after building each file object, run `validator.languageFile(obj)` / `validator.index(obj)`
  (`createV2Validator()` from `v2-format`, or the one passed in). Collect issues; if any file fails, throw
  `V2GenerateError` with `file` (the bucket path of the first failing file, in output order) and `issues`
  (`V2Issue[]`), message `Invalid v2 file <path>: <issue.path> <issue.message>; ...`.
- **Error class**: `V2GenerateError extends Error` with readonly `file: string` and `issues: readonly V2Issue[]`,
  `name = 'V2GenerateError'`. Not an `AppError`: it is not an HTTP error; T7 decides the HTTP status.
- **Input checks before mapping** (FR-007): a language whose code differs from its app list's `langCode`, or a code
  listed twice in the snapshot (any status), throws `V2GenerateError` with `file` = `languagePath(code)` (or
  `indexPath()` for a duplicate) and one issue naming the code.
- **Validator injection** (FR-012): `generateV2Files(snapshot, validator = createV2Validator())`, like the pack store's
  `deps.validator ?? createV2Validator()`.
- **Q4 (native name)**: no fallback; an empty `displayNameNative` reaches the validator and throws
  `/languages/<i>/nativeName must NOT have fewer than 1 characters`. If Q4 = "fall back", the mapping becomes
  `nativeName: displayNameNative || displayName` and one scenario changes; if Q4 = "skip", the language is filtered out
  before mapping.

## R9. revision / publishedAt (AC8, Q2)

- **Decision**: taken as given; written to `index.json` (`revision`, `publishedAt`) and to every language file
  (`revision`). Their format is checked by the schema (`revision` ≥ 1, `publishedAt` ISO 8601 UTC, real day).
- **If Q2 = add `publishedAt` to language files**: a T1 schema + types + drift-test change (optional field) and one
  extra line in the mapping; a separate task before T001.

## R10. Live-version guard

- **Decision**: add `'src/features/v2-publish'` to `LIVE_VERSION_GUARDED_FOLDERS` in
  `src/features/language-apps/language-apps.live-version.ts` and a line to the guard scenario
  (`the guarded folders should include "src/features/v2-publish"`), as spec 029 plan "Hand-offs" asks.
  The generator reads no pack `status` and compares no versions.
- **Catch**: the guard's first rule is the plain regex `/\.status\b/` (any `.status`, in
  `language-apps.live-version.steps.ts`), so a line like `language.status === 'active'` would be flagged although it
  reads a **language** status, not a pack status. Decision: the generator takes the language fields by destructuring
  (`const { code, status, ... } = entry.language`), which is the natural style for the field mapping anyway and is not
  matched; the guard keeps catching any `.status` read of a pack. This is recorded as a known limit of the guard (a
  regex, not a type check); tightening the guard is out of scope.

## R11. Tests

- **Decision**: one Gherkin feature per user story in `src/features/v2-publish/__tests__/`:
  `v2-publish.generate.feature` (US1), `v2-publish.errors.feature` (US2), `v2-publish.determinism.feature` (US3), with
  `*.steps.ts`. Steps build plain `LanguageApp` objects with a small helper (an app is visible unless the row says
  otherwise; defaults for packs, icon and engine settings) and plain language fields. No repository, no fixtures file:
  the feature has no repository (constitution III service-level scenarios apply; there is no HTTP surface or
  repository, so no API or contract scenarios, recorded in plan Complexity Tracking).
- One scenario in US1 builds its app list with the real `assembleLanguageApps` (from the language-apps public index)
  to prove the T5 → T6 hand-over end to end (a three-tier app with a title and order override).
