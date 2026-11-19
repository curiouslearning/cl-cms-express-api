# Data model: language app list (spec 029, CLT-206)

## New table `language_app_overrides` (migration `0025_language_app_overrides`)

`src/features/language-apps/language-apps.schema.ts`, `languageAppOverridesTable`.

| Column | Drizzle | SQL | Rule |
| --- | --- | --- | --- |
| `lang_code` | `langCode: text('lang_code').notNull()` | text not null | a language code; deleted with the language (R8) |
| `app_key` | `appKey: text('app_key').notNull()` | text not null | `<engine>` or `<engine>:<book>` (spec 026 `appKey`) |
| `state` | `state: text('state').$type<AppState>().notNull().default('on')` | text not null default 'on' | CHECK `state in ('on','off','removed')` |
| `title` | `title: text('title')` | text null | null, `""` or whitespace only = default title |
| `sort_order` | `sortOrder: integer('sort_order')` | integer null | null = no saved order |
| `updated_by` | `updatedBy: text('updated_by')` | text null | editor email (T12 writes) |
| `updated_at` | `updatedAt: instant('updated_at').notNull()` | timestamptz not null | |

- Primary key (`lang_code`, `app_key`) = the unique pair of AC12. No foreign key (spec Q3, research R8).
- CHECK constraint `language_app_overrides_state_check` (research R14). Adding a state later is a migration.
- `LanguageAppOverrideRecord = typeof languageAppOverridesTable.$inferSelect` in `language-apps.repository.ts`.
- `APP_STATES = ['on', 'off', 'removed'] as const` in `language-apps.types.ts`.
- Fixtures are **mock-only** (not seeded into Postgres by `db:seed`): the table stays empty on a seeded database, so the
  0025 table guard never blocks a rollback of a seeded database. T12 owns real writes.
- Down `drizzle/down/0025_language_app_overrides.sql`: `-- guard: table language_app_overrides` then `DROP TABLE`.

## Changed table `engines` (migration `0024_engine_cacheable`)

| Column | Drizzle | SQL |
| --- | --- | --- |
| `cacheable` | `cacheable: boolean('cacheable').notNull().default(true)` | boolean not null default true |

Existing rows get `true`. Down `drizzle/down/0024_engine_cacheable.sql`:
`-- guard: column engines.cacheable default 'true'` (as 0021 does: only rows changed away from the default hold data,
`src/shared/db/migrations.ts`, `rollback.ts`), then `ALTER TABLE "engines" DROP COLUMN "cacheable"`. Expand-only: the
previous image never names the column and its inserts get the default.

`Engine` (API, `engines.types.ts`) gains `cacheable: boolean`; `toEngine` maps it. Every builder of an `EngineRecord`
sets it: `engines.fixtures.ts` (both true), `engines.repository.contract.ts`, `content-items.uploads.ts` (new engine:
`true`; re-upload spreads `existing`).

## Read (unchanged) tables

- `content_items`: `id`, `kind`, `engineSlug`, `bookSlug` (`""` = none), `langCode`, `version`, `packBytes`
  (null = not ready), `iconBytes`, `iconSha256`. `status` is **not** read.
- `engines`: `slug`, `title`, `urlTemplate`, `userType`, `orientation`, `cacheable`.
- `cores`: `engineSlug`, `slug`, `title` (book titles).

## Loaded inputs (`language-apps.inputs.ts`)

```ts
export interface LanguageAppsInputs {
  langPacks: ContentItemRecord[];     // kind 'lang', of the requested languages (all when none given)
  enginePacks: ContentItemRecord[];   // kind 'engine'
  corePacks: ContentItemRecord[];     // kind 'core'
  engines: EngineRecord[];
  cores: CoreRecord[];
  overrides: LanguageAppOverrideRecord[];   // of the requested languages (all when none given)
}
```

One `LanguageAppsInputs` serves any number of `assembleLanguageApps(inputs, langCode)` calls (an all-languages run
loads once).

## Computed result (`language-apps.types.ts`)

```ts
import type { PackKind, UserType, Orientation } from '@/features/v2-format';

export type AppState = 'on' | 'off' | 'removed';

export interface PackRef { id: string; kind: PackKind; version: number }

/** Open union: later tickets may add codes; consumers show an unknown code generically. */
export type AppProblem =
  | { code: 'missing-runtime'; missing: 'engine-pack' | 'engine-record' }
  | { code: 'invalid-engine-settings'; field: 'userType' | 'url'; reason: string }
  | { code: 'missing-book-pack'; bookSlug: string }
  | { code: 'missing-icon'; pack: PackRef }
  | { code: 'pack-not-ready'; pack: PackRef };
export type AppProblemCode = AppProblem['code'];

/** Same field names as the v2 `V2Pack` (`kind`, `id`, `size`), plus `version`; `size` null = not ready. */
export interface ChosenPack {
  kind: PackKind;
  id: string;
  version: number;
  size: number | null;          // packBytes
}

export interface AppIcon { path: string; size: number; sha256: string }   // path = iconPath(lang pack id)

export interface AppEngineSettings {
  orientation: Orientation;
  userType: UserType | null;    // null when the stored value is not child|parent|both (problem)
  cacheable: boolean;
  urlTemplate: string;
  url: string | null;           // template filled with {lang} and {book}; null when invalid (problem)
}

export interface LanguageApp {
  appKey: string;               // 'ftm' | 'crwp:the-cat'
  appId: string;                // 'ftm::en' | 'crwp:the-cat::en'
  engineSlug: string;
  bookSlug: string | null;
  state: AppState;              // no override row = 'on'
  title: string;                // trimmed override title, or default title
  defaultTitle: string;
  isDefaultTitle: boolean;
  order: number | null;         // override sort_order
  packs: ChosenPack[];          // engine?, core?, lang; only the slots that have a version
  icon: AppIcon | null;
  engine: AppEngineSettings | null;   // null only when the engine record is missing
  problems: AppProblem[];       // order: missing-runtime, invalid-engine-settings, missing-book-pack, missing-icon,
                                //        pack-not-ready (engine, core, lang)
  visible: boolean;             // state === 'on' && problems.length === 0
}

export interface LanguageAppList {
  langCode: string;
  apps: LanguageApp[];          // byListOrder (research R7)
  visibleCount: number;
}
```

## URL filling (research R15)

`url = urlTemplate.replaceAll('{lang}', langCode).replaceAll('{book}', bookSlug)` (`{book}` only for a book app). The
result is invalid when it still contains `{` or `}`, or `new URL(url)` fails, or its protocol is not `http:`/`https:`.
Codes and slugs match the slug pattern, so no encoding is needed.

## Rules (state transitions)

None stored here: `state` is written by T12. Re-adding a removed app (T12) changes `state` only, so `title` and
`sort_order` survive (TL decision). A row whose app has no language pack stays and applies again when a pack returns.
