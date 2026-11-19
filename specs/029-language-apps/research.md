# Research: Build a language's app list (spec 029, CLT-206)

Each entry: decision, rationale, alternatives. Code references are to `main` at 7557c7f.

## R1. Version numbers are integers per slot

- **Decision**: `pickLiveVersion` compares `version` (`integer('version')` on `content_items`) numerically and returns
  the item with the highest one.
- **Rationale**: versions are allocated by `ContentItemsRepository.nextVersion` (highest + 1 per logical key, atomic via
  `content_item_versions`), so two items of one slot never share a version. No semver anywhere.
- **Alternatives**: comparing `createdAt` (rejected: the ticket says "highest version number", and clocks can tie).

## R2. `pickLiveVersion` shape and the AC3 rule

- **Decision**: `export function pickLiveVersion<T extends { version: number }>(versions: readonly T[]): T | undefined`
  in `src/features/language-apps/language-apps.live-version.ts`, exported from the feature's `index.ts`. It ignores
  every other field (including `status`). A test (`language-apps.live-version.feature`) scans the feature folder's
  non-test sources and fails if any file other than `language-apps.live-version.ts` reads `.status` of a pack or sorts or
  compares `.version` (simple text rules: `.status`, `.version <`, `.version >`, `b.version - a.version`,
  `a.version - b.version`, `Math.max(` over versions).
- **Rationale**: one place to add status rules later (decision D4); a cheap guard keeps it that way.
- **Conflict found**: `src/features/content-items/content-items.active.ts` (`activeItems`) already chooses versions by
  status and version for the v1 manifests and publishing. Spec Q2: leave it alone; it is deleted with the v1 path.
- **Alternatives**: an ESLint rule (rejected: heavier than the need).

## R3. App key, app id, icon path come from `v2-format`

- **Decision**: use `appKey(engine, book)`, `appId(engine, book, langCode)` and `iconPath(itemId)` from
  `@/features/v2-format` (public index). Book is `null` when the language pack's `bookSlug` is `""`.
- **Rationale**: spec 026 made these the only builders of those strings (AC8 there). Importing a feature's public index
  is allowed (constitution I).
- **Note**: the ticket's example `crwp:cat` is illustrative; fixture books are `the-cat` and `my-family`.

## R4. Which packs make up an app; what "three-tier" means here

- **Decision**: an app exists per distinct (`engineSlug`, `bookSlug`) among `kind = 'lang'` items with
  `langCode = <code>`. Slots: engine items (`kind 'engine'`, same engine); for a book app (`bookSlug !== ''`) core items
  (`kind 'core'`, same engine and book); lang items of that (engine, book, lang).
- **Rationale**: the upload already enforces that a three-tier engine's language pack names a reserved book and a
  two-tier one does not (`content-items.uploads.ts` `langTile`). Deriving "book app" from the pack keeps the builder
  correct even if an engine's `hasCoreLevel` were later flipped by a re-upload (the old packs keep their key).
- **Alternatives**: `engine.hasCoreLevel` decides (rejected: a flipped engine would give packs a key they were not
  uploaded under).

## R5. Ready pack and icon

- **Decision**: a chosen pack is ready when `packBytes !== null` (spec 028 data model: "packBytes null = not
  extracted"; set together with the files and manifest at upload). The icon is present when the chosen language pack
  has `iconBytes !== null` and `iconSha256 !== null`; then `icon = { path: iconPath(item.id), size: iconBytes, sha256:
  iconSha256 }`. `iconStorageKey` (the private copy) is not looked at (spec Q4).
- **Total bytes**: `packBytes` (null when not ready), which is also the v2 pack `size` (spec 026 FR-005).
- **Alternatives**: checking the content store for `static/packs/<id>/manifest.json` (rejected: an I/O call per pack
  and the builder must be side-effect free and fast; the row is written only after the manifest is).

## R6. Default title

- **Decision** (spec Q1): two-tier app → engine `title`; book app → the core's `title` from `EnginesRepository.findCores`
  for (engine, book), else the book slug. No engine record → the engine slug.
- **Rationale**: matches the spec 026 examples (`"Feed The Monster"`, `"My Family"`), which T6 must produce.
- **Alternatives**: "Engine — Book — Language" like `manifests.resolve.ts` (rejected: the v2 file is already per
  language; the examples drop it).

## R7. Ordering

- **Decision**: comparator `byListOrder`: (has order first) → `sortOrder` ascending → `title.localeCompare(other)` →
  `appKey < other ? -1 : …` (code-unit). `localeCompare` without a locale argument, as `bySlug`/`byCode` already do in
  this repo.
- **Rationale**: AC11; the code-unit tiebreak makes the result fully deterministic.

## R8. Overrides table, no foreign key, cascade through `deleteDependents`

- **Decision**: table `language_app_overrides` (`lang_code` text, `app_key` text, `state` text not null default `'on'`,
  `title` text null, `sort_order` integer null, `updated_by` text null, `updated_at` timestamptz not null), primary key
  (`lang_code`, `app_key`) (which is the unique pair). No database FK. Deleting a language removes its rows through the
  languages repository's existing `deleteDependents` hook, composed in `src/shared/data/repositories.ts` with the
  library's registry clean-up: Postgres inside the delete's transaction (`deleteLanguageAppOverrides(tx, code)`), mock
  through `overrides.deleteByLanguage(code)`.
- **Rationale**: CLAUDE.md "no foreign keys"; the mock cannot honour an FK; the library (spec 019) already uses exactly
  this hook for rows that exist only for a language. Overrides are not "references": they do not block the delete
  (unlike phonics or app contents).
- **Ticket conflict**: AC12 asks for "FK to languages with delete cascade" (spec Q3).
- **Alternatives**: a real FK `ON DELETE CASCADE` plus a mock-only delete (rejected: two mechanisms, and the first FK
  in the schema). A `seq` column is not needed: the list order is computed, never insertion order.

## R9. Overrides repository surface

- **Decision**: `LanguageAppOverridesRepository { findByLanguage(langCode): Promise<LanguageAppOverrideRecord[]>;
  deleteByLanguage(langCode): Promise<number> }`. `findByLanguage` returns rows by app key (code-unit). Writes (insert,
  upsert, delete one) are T12. The mock takes a seed array (fixtures) so scenarios can seed rows.
- **Rationale**: "read-only repository" (ticket) plus the one delete the cascade needs.

## R10. `cacheable` on engines

- **Decision**: migration adds `cacheable boolean NOT NULL DEFAULT true` to `engines` (expand-only; the previous image
  ignores it, and its upserts get the default). Drizzle: `cacheable: boolean('cacheable').notNull().default(true)`.
  `EngineRecord` gains it; `Engine` (API) gains `cacheable: boolean`. `EnginesRepository.updateOrientation` becomes
  `update(slug, patch: Partial<Pick<EngineRecord, 'orientation' | 'cacheable'>>)` (only caller: `engines.service.ts`).
  `updateEngineSchema` = `z.object({ orientation: z.enum(ORIENTATIONS).optional(), cacheable: z.boolean().optional() })`
  `.strict()`-like refinement "at least one field". The upload of a new engine sets `cacheable: true`; a re-upload
  spreads `existing`, so it keeps the value. `onChange('engine settings changed')`.
- **Rationale**: AC13; `manifests.service.ts` writes `cacheable: true` on every entry today, so true keeps behaviour.
- **Note**: the existing body schema is not strict (unknown keys are dropped by Zod); keep it so (`additionalProperties:
  false` in openapi already documents intent). An empty body after stripping is a 400.

## R11. No route, no `app.ts` wiring in this ticket

- **Decision**: `index.ts` exports `createLanguageAppsBuilder(deps)` (the composition function; returns
  `{ build(langCode) }`), `pickLiveVersion`, the types, the overrides repository factories, table and seed. It does
  not mount a router. T6 and T12 wire the builder in `src/app.ts` with ports.
- **Deps (ports, typed from other features' public exports)**: `contentItems: Pick<ContentItemsRepository, 'findAll'>`,
  `engines: Pick<EnginesRepository, 'findAll' | 'findCores'>`, `overrides: Pick<LanguageAppOverridesRepository,
  'findByLanguage'>`. Same pattern as `contentItemsModule`'s `engines: Pick<EnginesRepository, …>`.
- **Constitution III deviation**: no `language-apps.api.feature` (no HTTP surface yet). Recorded in plan Complexity
  Tracking; T12 adds it with the routes. The engine changes are covered through `engines.api.feature`.
- **Alternatives**: a read-only `GET /api/languages/:code/apps` now (rejected: the route belongs to T12, with its
  roles and response shape decided there; YAGNI).

## R12. Reads per build

- **Decision**: `contentItems.findAll({ kind: 'lang', langCode })`, `findAll({ kind: 'engine' })`,
  `findAll({ kind: 'core' })`, `engines.findAll()`, `engines.findCores()`, `overrides.findByLanguage(langCode)`, in
  parallel. Grouping and choosing are in memory.
- **Rationale**: the filters already exist in `ContentItemFilter`; catalogues are small. T6 builds many languages and
  can later pass a preloaded snapshot (not needed now).

## R13. Seed data

- **Decision**: fixtures `languageAppOverridesFixtures()`: `en`/`ftm` title "Feed The Monster (English)" sort 1;
  `en`/`crwp:the-cat` sort 2; `es`/`crwp:old-book` state `removed` (an orphan row: shows AC10 in the seeded data).
  Seeded with `insertMissing` (idempotent) in `src/shared/db/seed.ts`.
