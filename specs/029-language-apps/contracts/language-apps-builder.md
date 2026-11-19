# Contract: language app list builder (in-process, `@/features/language-apps`)

Consumers: T6 generator (CLT-207), T12/T13 Apps tab routes, T19 preview. No HTTP surface in this ticket.

## Exports from `src/features/language-apps/index.ts`

```ts
export function pickLiveVersion<T extends { version: number }>(versions: readonly T[]): T | undefined;

export interface LanguageAppsBuilderDeps {
  contentItems: Pick<ContentItemsRepository, 'findAll'>;
  engines: Pick<EnginesRepository, 'findAll' | 'findCores'>;
  overrides: Pick<LanguageAppOverridesRepository, 'findByLanguage'>;
}
export interface LanguageAppsBuilder {
  build: (langCode: string) => Promise<LanguageAppList>;
}
export function createLanguageAppsBuilder(deps: LanguageAppsBuilderDeps): LanguageAppsBuilder;

// repository + persistence (registered in src/shared/data/repositories.ts, schema.ts, seed.ts)
export type { LanguageAppOverrideRecord, LanguageAppOverridesRepository };
export { createMockLanguageAppOverridesRepository, createPostgresLanguageAppOverridesRepository,
         deleteLanguageAppOverrides, seedLanguageAppOverrides, languageAppOverridesTable };
export { APP_STATES };
export type { AppState, AppProblem, AppProblemCode, ChosenPack, AppIcon, AppEngineSettings, LanguageApp,
              LanguageAppList };
```

## `pickLiveVersion`

| Input | Output |
| --- | --- |
| `[]` | `undefined` |
| versions 1, 3, 2 | the item with version 3 |
| v1 `production`, v2 `development` | v2 (status ignored) |
| one item | that item |

Does not mutate or reorder its input.

## `build(langCode)`

- Never writes. Never throws for an unknown language (returns an empty list). Repository errors propagate.
- Pure assembly over: lang items of `langCode`, all engine and core items, engines, cores, overrides of `langCode`.
- Output shape and rules: data-model.md "Computed result"; ordering research R7; problems spec FR-004.

Example (fixtures-like data, all packs ready, `en`):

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
        { "itemId": "c0000000-0000-4000-8000-000000000002", "kind": "engine", "version": 2, "totalBytes": 4200000 },
        { "itemId": "c0000000-0000-4000-8000-000000000012", "kind": "lang", "version": 2, "totalBytes": 1800000 }
      ],
      "icon": { "path": "static/icons/c0000000-0000-4000-8000-000000000012.png", "size": 12345, "sha256": "2d71…" },
      "engine": { "orientation": "landscape", "userType": "child", "cacheable": true,
                  "urlTemplate": "https://apps.curiouslearning.org/ftm/?cr_lang={lang}" },
      "problems": [], "visible": true
    },
    {
      "appKey": "crwp:the-cat", "appId": "crwp:the-cat::en", "engineSlug": "crwp", "bookSlug": "the-cat",
      "state": "on", "title": "The Cat", "defaultTitle": "The Cat", "isDefaultTitle": true, "order": 2,
      "packs": [
        { "itemId": "c0000000-0000-4000-8000-000000000007", "kind": "engine", "version": 1, "totalBytes": 2500000 },
        { "itemId": "c0000000-0000-4000-8000-000000000008", "kind": "core", "version": 1, "totalBytes": null },
        { "itemId": "c0000000-0000-4000-8000-000000000009", "kind": "lang", "version": 1, "totalBytes": 950000 }
      ],
      "icon": null,
      "engine": { "orientation": "portrait", "userType": "child", "cacheable": true,
                  "urlTemplate": "https://apps.curiouslearning.org/crwp/?book={book}&lang={lang}" },
      "problems": [ { "code": "missing-icon" }, { "code": "pack-not-ready", "kinds": ["core"] } ],
      "visible": false
    }
  ]
}
```
