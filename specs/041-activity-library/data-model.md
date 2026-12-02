# Data model: Activity library (CLT-132)

No stored entity. All types are answers (`activity-library.types.ts`), built from these sources:

| Source | Port | Used for |
|---|---|---|
| engines repository | `engines.findAll`, `findCores`, `findEngineSlugReservations`, `findCoreSlugReservations` | engines, books, kind, settings, initialized |
| content-items repository | `contentItems.findAll()` | slots and versions |
| languages repository | `languageNames()`, `language(code)` | display names; known language |
| requirements | `requirementsOf({ engineSlug, coreSlug })` | requirements summary |
| language-apps builder | `appOf(code, appKey)` | the language app |
| language-assets | `checkApp(app, code)` | the library check |

## Answer types

```text
TierVersion       { id, version, versionNotes, size, packBytes|null, fileCount|null, hasIcon, uploadedBy|null, createdAt }
TierSummary       { count, newest: TierVersion|null }
ActivityLanguage  { langCode, languageDisplayName|null, lang: TierSummary }
ActivityBook      { slug, title, initialized, core: TierSummary, languages: ActivityLanguage[] }
ActivityKind      'game' | 'book-player'
ActivityEngine    { slug, title, kind, initialized, engine: TierSummary, books: ActivityBook[], languages: ActivityLanguage[] }
ActivityLibrary   { engines: ActivityEngine[] }

RequirementsSummary { source, revision|null, ruleCount }
EngineSettings    { orientation, userType, cacheable, urlTemplate }
ActivityBookDetail   ActivityBook + { versions: TierVersion[], requirements: RequirementsSummary|null }
ActivityEngineDetail ActivityEngine (books replaced by ActivityBookDetail[]) +
                     { settings: EngineSettings|null, versions: TierVersion[], requirements: RequirementsSummary|null }
                     (requirements: the engine's list in force, for every engine; a book's `requirements` is its own
                      list, which CLT-129 applies on top of the engine's: review T008)
ActivityLangApp   { appKey, state, title, visible, problems, packs }   (from LanguageApp)
ActivityLangDetail {
  engine: { slug, title, kind }, book: { slug, title }|null,
  language: { code, displayName|null },
  versions: TierVersion[], app: ActivityLangApp|null, library: AppAssetCheck|null
}
```

## Rules

- **Engine set**: engine records ∪ engine slug reservations ∪ engine slugs of content items. `initialized` = has a
  record. Title = record title, else the slug.
- **Kind**: record's `hasCoreLevel`; without a record, `book-player` when any core record, core reservation or core
  item exists under the slug, else `game`.
- **Book set** (book-player only): core records ∪ core reservations ∪ book slugs of core and lang items. `initialized`
  = has a core record. Title = record title, else the slug
  (content items do not store a book title).
- **Languages**: the lang items under (engine, book) grouped by `langCode`. A game's languages are its lang items with
  `bookSlug` null; a book-player's engine-level `languages` is always empty.
- **TierVersion** from a content-item record: `size` = `size`; `packBytes`, `fileCount` = `packFileCount`; `hasIcon` =
  icon stored (`iconStorageKey !== null`); `createdAt` ISO string.
- **Versions** newest first by `version` desc. **Summary**: count and the first of that list.
- **Order**: as research R7.
- **App key**: `engine` or `engine:book` (spec 026).
