# Research: Build a language's app list (spec 029, CLT-206)

Each entry: decision, rationale, alternatives. Code references are to `main` at 7557c7f.

## R1. Version numbers are integers per slot

- **Decision**: `pickLiveVersion` compares `version` (`integer('version')` on `content_items`) numerically.
- **Rationale**: versions are allocated by `ContentItemsRepository.nextVersion` (highest + 1 per logical key, atomic via
  `content_item_versions`), so two items of one slot never share a version. No semver anywhere.
- **Alternatives**: comparing `createdAt` (rejected: the ticket says "highest version number", and clocks can tie).

## R2. `pickLiveVersion` shape, tie rule and the AC3 guard

- **Decision**: `export function pickLiveVersion<T extends { version: number; id: string }>(versions: readonly T[]):
  T | undefined` in `src/features/language-apps/language-apps.live-version.ts`. Highest `version`; on equal versions
  the greater `id` (plain `<` string order), so the result never depends on input order. Ignores every other field
  (including `status`).
- **Guard**: `export const LIVE_VERSION_GUARDED_FOLDERS = ['src/features/language-apps'] as const`-like readonly list,
  exported from the feature's `index.ts`. `language-apps.live-version.feature` scans the non-test `.ts` sources of every
  listed folder and fails if any file other than `language-apps.live-version.ts` reads a pack's `.status` or compares
  `.version` (text rules: `.status`, `.version <`, `.version >`, `.version -`, `- a.version`/`- b.version`,
  `Math.max(`). T6 (generator) and T19 (preview) add their folders to the list (plan Hand-offs).
- **Limit (QA round 1)**: the guard is a text heuristic over source lines, not a type or AST check. It catches the usual
  forms (`.status`, `a.version - b.version`, `x.version > y.version`, `Math.max(`) but not, say, a destructured
  `({ version }) => version > n` or a comparison spread over several lines. Review stays the real gate; the guard only
  stops the obvious slip.
- **Conflict found**: `src/features/content-items/content-items.active.ts` (`activeItems`) already chooses versions by
  status and version for the v1 manifests and publishing. Spec Q2: leave it alone; it is deleted with the v1 path. The
  ticket's AC3 wording needs Miguel's OK to say "v2 code".
- **Alternatives**: an ESLint rule (rejected: heavier than the need).

## R3. App key, app id, icon path come from `v2-format`

- **Decision**: use `appKey(engine, book)`, `appId(engine, book, langCode)` and `iconPath(itemId)` from
  `@/features/v2-format` (public index). Book is `null` when the language pack's `bookSlug` is `""`.
- **Rationale**: spec 026 made these the only builders of those strings. Importing a feature's public index is allowed.
- **Note**: the ticket's example `crwp:cat` is illustrative; fixture books are `the-cat` and `my-family`.

## R4. Which packs make up an app; what "three-tier" means here

- **Decision**: an app exists per distinct (`engineSlug`, `bookSlug`) among `kind = 'lang'` items with
  `langCode = <code>`. Slots: engine items (`kind 'engine'`, same engine); for a book app (`bookSlug !== ''`) core items
  (`kind 'core'`, same engine and book); lang items of that (engine, book, lang).
- **Rationale**: the upload already enforces that a three-tier engine's language pack names a reserved book and a
  two-tier one does not (`content-items.uploads.ts` `langTile`). Deriving "book app" from the pack keeps keys stable
  even if an engine's `hasCoreLevel` were flipped by a re-upload.
- **Alternatives**: `engine.hasCoreLevel` decides (rejected: a flipped engine would give packs a key they were not
  uploaded under).

## R5. Ready pack and icon

- **Decision**: a chosen pack is ready when `packBytes !== null` (spec 028: "packBytes null = not extracted"; set
  together with the files and manifest at upload). The icon is present when the chosen language pack has
  `iconBytes !== null` and `iconSha256 !== null`; then `icon = { path: iconPath(item.id), size: iconBytes, sha256:
  iconSha256 }`. `iconStorageKey` (the private copy) is not looked at (spec Q4).
- **Size**: `packBytes` (null when not ready), which is also the v2 pack `size` (spec 026 FR-005).
- **Since spec 028** a failed extraction fails the whole upload (spec 028 user story 3: no row is created), so only
  pre-028 rows are not ready. Consequence (Q4): pre-028 apps stay invisible until CLT-205; T6 must not go live before.
- **Alternatives**: checking the content store for `static/packs/<id>/manifest.json` (rejected: I/O per pack; the
  builder must be side-effect free and fast; the row is written only after the manifest is).

## R6. Default title

- **Decision** (spec Q1): two-tier app → engine `title`; book app → the core's `title` (from `findCores`) for
  (engine, book), else the book slug. No engine record → the engine slug.
- **Rationale**: matches the spec 026 examples (`"Feed The Monster"`, `"My Family"`), which T6 must produce.
- **Known limit** (spec Q7): these titles are usually English. T13 labels them "default title" so editors set one in
  the language.
- **Alternatives**: "Engine — Book — Language" like `manifests.resolve.ts` (rejected: the v2 file is already per
  language; the examples drop it).

## R7. Ordering

- **Decision**: comparator `byListOrder`: (has order first) → `sortOrder` ascending → `compareText(title, other)` from
  `src/shared/data/collation.ts` (the repository's fixed root collation, `Intl.Collator('und', { sensitivity:
  'variant' })`) → app key by plain `<`.
- **Rationale**: AC11 says "locale compare"; `compareText` is that, but independent of the host's ICU locale, which
  `localeCompare()` without a locale is not (the comment in `collation.ts`). It already exists, so no new helper.
  `bySlug`/`byCode` in engines/languages still use bare `localeCompare`; changing them is out of scope.

## R8. Overrides table, no foreign key, cascade through `deleteDependents`

- **Decision**: table `language_app_overrides` (data-model.md), primary key (`lang_code`, `app_key`). No database FK.
  Deleting a language removes its rows through the languages repository's `deleteDependents` hook, composed in
  `src/shared/data/repositories.ts` with the library's registry clean-up: Postgres inside the delete's transaction
  (`deleteLanguageAppOverrides(tx, code)`), mock through `overrides.deleteByLanguage(code)`.
- **Rationale**: CLAUDE.md "no foreign keys"; the mock cannot honour an FK; the library (spec 019) already uses this
  hook for rows that exist only for a language. Overrides do not block the delete.
- **Ticket conflict**: AC12 asks for "FK to languages with delete cascade" (spec Q3; ticket wording needs Miguel's OK).
- **Alternatives**: a real FK `ON DELETE CASCADE` plus a mock-only delete (rejected: two mechanisms, and the first FK
  in the schema).

## R9. Overrides repository surface

- **Decision**: `LanguageAppOverridesRepository { findByLanguages(langCodes?: readonly string[]):
  Promise<LanguageAppOverrideRecord[]>; deleteByLanguage(langCode): Promise<number> }`. `findByLanguages` with no
  argument returns every row; with codes, only theirs (`[]` → none); ordered by language code then app key (plain `<`).
  The mock takes a seed array so tests can provide rows. Writes are T12.
- **Hand-off to T12**: override writes must lock the language like phonics and app-content writes do:
  `lockLanguageForShare(tx, code)` on Postgres, the shared `lockLanguage` keyed lock in the mock. Then a write and a
  language delete never interleave (otherwise a row could be written for a language deleted a moment before).

## R10. `cacheable` on engines

- **Decision**: migration adds `cacheable boolean NOT NULL DEFAULT true` to `engines` (expand-only). Down guard
  `-- guard: column engines.cacheable default 'true'` (like 0021: an untouched column does not block a rollback).
  `EngineRecord` gains it; `Engine` (API) gains `cacheable: boolean`. `EnginesRepository.updateOrientation` becomes
  `update(slug, patch: Partial<Pick<EngineRecord, 'orientation' | 'cacheable'>>)` (only caller: `engines.service.ts`).
  `updateEngineSchema` = both fields optional, refined "at least one of orientation or cacheable". A new engine upload
  sets `cacheable: true`; a re-upload spreads `existing`, so it keeps the value.
- **Rebuild reason**: `onChange('engine settings changed')` (was `'engine orientation changed'`). Checked: no scenario
  or other code asserts the old reason string (only `engines.service.ts` produces it).
- **v1 note**: `manifests.service.ts`, `manifests.reconcile.ts` and the manifests validation still write
  `cacheable: true`; the engine setting takes effect only through v2 (T6). Not changed here.

## R11. Loader and pure assembler; no route, no `app.ts` wiring

- **Decision**: `loadLanguageAppsInputs(deps, langCodes?)` (reads only) and `assembleLanguageApps(inputs, langCode)`
  (pure). `createLanguageAppsBuilder(deps).build(code)` = load([code]) + assemble. Builder scenarios call the
  assembler with plain inputs; one loader scenario uses the mock repositories (reads, and nothing changes).
- **Rationale**: T6 publishes every language in one run: one load, many assembles. Pure assembly is trivially side
  effect free (AC14).
- **Deps (ports typed from other features' public exports)**: `contentItems: Pick<ContentItemsRepository, 'findAll'>`,
  `engines: Pick<EnginesRepository, 'findAll' | 'findCores'>`, `overrides: Pick<LanguageAppOverridesRepository,
  'findByLanguages'>`.
- **Constitution III deviation**: no `language-apps.api.feature` (no HTTP surface yet). Recorded in plan Complexity
  Tracking; T12 adds it with the routes.
- **Alternatives**: a read-only `GET /api/languages/:code/apps` now (rejected: belongs to T12; YAGNI).

## R12. Reads per load

- Six parallel reads (contract). The `ContentItemFilter` has one `langCode`, so several languages read every lang
  pack and filter in memory. Catalogues are small.

## R13. Fixtures are mock-only

- **Decision**: `languageAppOverridesFixtures()` feed only the mock: `en`/`ftm` title "Feed The Monster (English)"
  sort 1; `en`/`crwp:the-cat` sort 2; `haitian-creole`/`ftm` state `off` (the one deletable language, for the
  delete-with-language scenario, T003); `es`/`crwp:old-book` state `removed` (an orphan row). No Postgres seed function,
  no `src/shared/db/seed.ts` change.
- **Rationale**: the rollback scenarios in `rollback.db.feature` / `scripts.db.feature` run on a seeded database; an
  empty table means the 0025 table guard never blocks them and their "data was dropped" assertions do not change. T12
  owns real writes.

## R14. Unknown `state`: CHECK constraint

- **Decision**: `check('language_app_overrides_state_check', sql\`${table.state} in ('on','off','removed')\`)` (the
  repository already has one CHECK: `publishing_state_single_row`).
- **Rationale**: a bad value is refused when written, instead of the builder silently guessing what devices get.
  Adding a state later needs a migration, which is acceptable for a closed product list.
- **Alternatives**: treat unknown values as `off` in the builder (rejected: hides data errors; the type would lie).

## R15. URL and user type checked in the builder (visible = will be published)

- **Decision**: the builder fills the URL (data-model.md "URL filling") and narrows `userType` to `USER_TYPES` from
  `@/features/v2-format`. Failures give `invalid-engine-settings` with `field` `url` or `userType` and a short reason
  ("{book} is not filled", "not an absolute http(s) URL", "must be child, parent or both"), and set that field to null.
  Orientation needs no check (engines and v2 share the same three values, enforced by the engine validation).
- **Rationale**: T6 then publishes exactly the visible apps, with no second rule set; the v2 schema requires both.

## R16. `ChosenPack` field names follow `V2Pack`

- **Decision**: `{ kind: PackKind, id, version, size }` (was `itemId`, `totalBytes`). `size` is `number | null` (null =
  not ready) where `V2Pack.size` is a number; T6 only writes visible apps, whose sizes are all set. `version` is extra
  (the Apps tab shows it). `PackKind` from `v2-format` is the same three values as `ContentKind`.

## R17. Icon required at upload (Q6, T008; accepted 2026-11-19)

- **Current behaviour**: the icon is optional for a language upload (`content-items.uploads.ts` `checkFiles`); a failed
  extraction already fails the whole upload (spec 028 user story 3, FR-004 clean-up).
- **Decision**: refuse a language upload without an icon (400, "A language pack needs its
  icon. Attach a PNG as the "icon" field."). Builder unchanged either way.
