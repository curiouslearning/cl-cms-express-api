# Contract: language app list builder (in-process, `@/features/language-apps`)

Consumers: T6 generator (CLT-207), T12/T13 Apps tab routes, T19 preview. No HTTP surface in this ticket.

## Exports from `src/features/language-apps/index.ts`

```ts
// version choice
export function pickLiveVersion<T extends { version: number; id: string }>(versions: readonly T[]): T | undefined;
/** Folders whose sources may not choose versions themselves; T6 and T19 add their folders. */
export const LIVE_VERSION_GUARDED_FOLDERS: readonly string[];   // ['src/features/language-apps']

// loading (reads only) and assembling (pure)
export interface LanguageAppsDeps {
  contentItems: Pick<ContentItemsRepository, 'findAll'>;
  engines: Pick<EnginesRepository, 'findAll' | 'findCores'>;
  overrides: Pick<LanguageAppOverridesRepository, 'findByLanguages'>;
}
export function loadLanguageAppsInputs(deps: LanguageAppsDeps, langCodes?: readonly string[]): Promise<LanguageAppsInputs>;
export function assembleLanguageApps(inputs: LanguageAppsInputs, langCode: string): LanguageAppList;

// convenience wrapper for one language
export interface LanguageAppsBuilder { build: (langCode: string) => Promise<LanguageAppList> }
export function createLanguageAppsBuilder(deps: LanguageAppsDeps): LanguageAppsBuilder;   // load([code]) + assemble

// repository + persistence (registered in src/shared/data/repositories.ts and src/shared/db/schema.ts)
export type { LanguageAppOverrideRecord, LanguageAppOverridesRepository };
export { createMockLanguageAppOverridesRepository, createPostgresLanguageAppOverridesRepository,
         deleteLanguageAppOverrides, languageAppOverridesTable, APP_STATES };
export type { AppState, AppProblem, AppProblemCode, PackRef, ChosenPack, AppIcon, AppEngineSettings, LanguageApp,
              LanguageAppList, LanguageAppsInputs };
```

## `pickLiveVersion`

| Input | Output |
| --- | --- |
| `[]` | `undefined` |
| versions 1, 3, 2 | the item with version 3 |
| v1 `production`, v2 `development` | v2 (status ignored) |
| two items with version 2, ids `b…` and `a…` | the one with id `b…` (greater id, plain string order) |
| one item | that item |

Does not mutate or reorder its input.

## `loadLanguageAppsInputs(deps, langCodes?)`

- Six parallel reads: lang packs (`findAll({ kind: 'lang', langCode })` for one code; `findAll({ kind: 'lang' })`
  filtered in memory for several or none), engine packs, core packs, engines, cores, `overrides.findByLanguages(codes)`.
- Never writes.

## `assembleLanguageApps(inputs, langCode)`

- Pure; never throws for an unknown language (returns an empty list).
- Output shape and rules: data-model.md "Computed result"; ordering research R7; problems spec FR-004.

Example (`en`; the FTM packs are ready and have an icon, the CRWP core pack is not ready and the CRWP language pack has
no icon):

```json
{
  "langCode": "en",
  "visibleCount": 1,
  "apps": [
    {
      "appKey": "ftm", "appId": "ftm::en", "engineSlug": "ftm", "bookSlug": null,
      "state": "on", "title": "Feed The Monster (English)", "defaultTitle": "Feed The Monster",
      "isDefaultTitle": false, "order": 1,
      "packs": [
        { "kind": "engine", "id": "c0000000-0000-4000-8000-000000000002", "version": 2, "size": 4200000 },
        { "kind": "lang", "id": "c0000000-0000-4000-8000-000000000012", "version": 2, "size": 1800000 }
      ],
      "icon": { "path": "static/icons/c0000000-0000-4000-8000-000000000012.png", "size": 12345, "sha256": "2d71…" },
      "engine": { "orientation": "landscape", "userType": "child", "cacheable": true,
                  "urlTemplate": "https://apps.curiouslearning.org/ftm/?cr_lang={lang}",
                  "url": "https://apps.curiouslearning.org/ftm/?cr_lang=en" },
      "problems": [], "visible": true
    },
    {
      "appKey": "crwp:the-cat", "appId": "crwp:the-cat::en", "engineSlug": "crwp", "bookSlug": "the-cat",
      "state": "on", "title": "The Cat", "defaultTitle": "The Cat", "isDefaultTitle": true, "order": 2,
      "packs": [
        { "kind": "engine", "id": "c0000000-0000-4000-8000-000000000007", "version": 1, "size": 2500000 },
        { "kind": "core", "id": "c0000000-0000-4000-8000-000000000008", "version": 1, "size": null },
        { "kind": "lang", "id": "c0000000-0000-4000-8000-000000000009", "version": 1, "size": 950000 }
      ],
      "icon": null,
      "engine": { "orientation": "portrait", "userType": "child", "cacheable": true,
                  "urlTemplate": "https://apps.curiouslearning.org/crwp/?book={book}&lang={lang}",
                  "url": "https://apps.curiouslearning.org/crwp/?book=the-cat&lang=en" },
      "problems": [
        { "code": "missing-icon", "pack": { "id": "c0000000-0000-4000-8000-000000000009", "kind": "lang", "version": 1 } },
        { "code": "pack-not-ready", "pack": { "id": "c0000000-0000-4000-8000-000000000008", "kind": "core", "version": 1 } }
      ],
      "visible": false
    }
  ]
}
```
