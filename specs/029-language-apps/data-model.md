# Data model: language app list (spec 029, CLT-206)

## New table `language_app_overrides` (migration `0025_language_app_overrides`)

`src/features/language-apps/language-apps.schema.ts`, `languageAppOverridesTable`.

| Column | Drizzle | SQL | Rule |
| --- | --- | --- | --- |
| `lang_code` | `langCode: text('lang_code').notNull()` | text not null | a language code; deleted with the language (R8) |
| `app_key` | `appKey: text('app_key').notNull()` | text not null | `<engine>` or `<engine>:<book>` (spec 026 `appKey`) |
| `state` | `state: text('state').$type<AppState>().notNull().default('on')` | text not null default 'on' | `on` \| `off` \| `removed` |
| `title` | `title: text('title')` | text null | null or `""` = default title |
| `sort_order` | `sortOrder: integer('sort_order')` | integer null | null = no saved order |
| `updated_by` | `updatedBy: text('updated_by')` | text null | editor email (T12 writes) |
| `updated_at` | `updatedAt: instant('updated_at').notNull()` | timestamptz not null | |

Primary key (`lang_code`, `app_key`) = the unique pair of AC12. No foreign key (spec Q3, research R8).

`LanguageAppOverrideRecord = typeof languageAppOverridesTable.$inferSelect` in `language-apps.repository.ts`.
`APP_STATES = ['on', 'off', 'removed'] as const` in `language-apps.types.ts`.

Down `drizzle/down/0025_language_app_overrides.sql`: `-- guard: table language_app_overrides` then `DROP TABLE`.

## Changed table `engines` (migration `0024_engine_cacheable`)

| Column | Drizzle | SQL |
| --- | --- | --- |
| `cacheable` | `cacheable: boolean('cacheable').notNull().default(true)` | boolean not null default true |

Existing rows get `true`. Down `drizzle/down/0024_engine_cacheable.sql`: `-- guard: column engines.cacheable` then
`ALTER TABLE "engines" DROP COLUMN "cacheable"`. Expand-only: the previous image never names the column and its
inserts get the default.

`Engine` (API, `engines.types.ts`) gains `cacheable: boolean`; `toEngine` maps it. Every builder of an `EngineRecord`
sets it: `engines.fixtures.ts` (both true), `engines.repository.contract.ts`, `content-items.uploads.ts` (new engine:
`true`; re-upload spreads `existing`).

## Read (unchanged) tables

- `content_items`: `id`, `kind`, `engineSlug`, `bookSlug` (`""` = none), `langCode`, `version`, `packBytes`
  (null = not ready), `iconBytes`, `iconSha256`. `status` is **not** read.
- `engines`: `slug`, `title`, `urlTemplate`, `userType`, `orientation`, `cacheable`.
- `cores`: `engineSlug`, `slug`, `title` (book titles).

## Computed result (`language-apps.types.ts`)

```ts
export type AppState = 'on' | 'off' | 'removed';
export type AppProblemCode = 'missing-runtime' | 'missing-book-pack' | 'missing-icon' | 'pack-not-ready';
export type AppProblem =
  | { code: 'missing-runtime' | 'missing-book-pack' | 'missing-icon' }
  | { code: 'pack-not-ready'; kinds: ContentKind[] };   // kinds in order engine, core, lang

export interface ChosenPack {
  itemId: string;
  kind: ContentKind;          // 'engine' | 'core' | 'lang'
  version: number;
  totalBytes: number | null;  // packBytes; null = not ready
}

export interface AppIcon { path: string; size: number; sha256: string }   // path = iconPath(lang pack id)

export interface AppEngineSettings {
  orientation: Orientation;
  userType: string;
  cacheable: boolean;
  urlTemplate: string;
}

export interface LanguageApp {
  appKey: string;               // 'ftm' | 'crwp:the-cat'
  appId: string;                // 'ftm::en' | 'crwp:the-cat::en'
  engineSlug: string;
  bookSlug: string | null;
  state: AppState;              // no override row = 'on'
  title: string;                // override title or default title
  defaultTitle: string;
  isDefaultTitle: boolean;
  order: number | null;         // override sort_order
  packs: ChosenPack[];          // engine?, core?, lang; only the slots that have a version
  icon: AppIcon | null;
  engine: AppEngineSettings | null;   // null only when the engine record is missing
  problems: AppProblem[];       // order: missing-runtime, missing-book-pack, missing-icon, pack-not-ready
  visible: boolean;             // state === 'on' && problems.length === 0
}

export interface LanguageAppList {
  langCode: string;
  apps: LanguageApp[];          // byListOrder (research R7)
  visibleCount: number;
}
```

## Rules (state transitions)

None stored here: `state` is written by T12. Re-adding a removed app (T12) changes `state` only, so `title` and
`sort_order` survive (TL decision).
