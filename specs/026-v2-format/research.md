# Research: v2 device file format (spec 026, CLT-202)

## R1. Validator: reuse Ajv

- **Decision**: Ajv 2020 (`ajv/dist/2020.js`), already a runtime dependency and used by `src/features/apps/apps.json-schema.ts`
  (strict mode, `allErrors`). No new dependency.
- **Why**: the constitution (VII) prefers existing dependencies; Zod would not give a JSON Schema file the Expo app can
  run unchanged.
- **Rejected**: `ajv-formats` for `format: date-time`/`uri` (a new dependency; formats are annotations in 2020-12 unless
  asserted). Patterns are used instead (R3).

## R2. Where the format lives

- **Decision**: `src/features/v2-format/` (the ticket's suggestion): `schema/*.schema.json`, `examples/**/*.json`,
  `v2-format.types.ts`, `v2-format.paths.ts`, `v2-format.validate.ts`, `index.ts` (public API). No routes, repository or
  table, so no `*.api.feature`/`*.repository.feature` (Complexity Tracking in plan.md).
- **Why not `src/shared/`**: the format is a business contract (it names engines, books, packs), and `src/shared/` must
  not hold feature-specific rules. Later features (publishing) import it via `@/features/v2-format`.

## R3. Field forms

- `publishedAt`: pattern `^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(\.\d{1,9})?Z$` (UTC only, `Z`), matching
  `Date.prototype.toISOString()`.
- `url`: pattern `^https?://\S+$` (absolute URL from the engine template; `{lang}`/`{book}` already substituted, so a
  pattern also refuses leftover braces: `^https?://[^\s{}]+$`).
- `icon.path`: pattern `^static/icons/[A-Za-z0-9][A-Za-z0-9_-]*\.png$` (= `iconPath(id)`), so it can never be a URL.
- `sha256`: `^[0-9a-f]{64}$`; pack file `md5`: `^[0-9a-f]{32}$`.
- Sizes: integers; `icon.size` >= 1; pack `size` and file sizes >= 0 (an empty file is possible).
- Text fields (`name`, `nativeName`, `englishName`, `script`, `title`): non-empty strings.

## R4. Slugs and the `:` separator

- **Finding**: engine slugs (`contentSlugSchema` in `engines.validation.ts`), core/book slugs (same schema for
  `POST /api/core-slugs`; `slug` in `content-items.validation.ts` for uploads) all use `^[a-z0-9][a-z0-9-]*$`, which
  forbids `:`. Language codes created through `/api/languages` use the same pattern. No new slug rule is needed.
- **Observation (not changed here)**: the upload field `langCode` in `content-items.validation.ts` is only
  `z.string().trim().toLowerCase().min(1).max(64)`; it does not forbid `:` or `/`. The v2 schema refuses such a code
  in the files (`langCode`/`code` use the slug pattern), so a bad code fails validation at publish time.
- **Decision**: `engine`, `book`, `langCode` and `languages[].code` in the files use the slug pattern; `id` has the
  pattern `^[a-z0-9][a-z0-9-]*(:[a-z0-9][a-z0-9-]*)?::[a-z0-9][a-z0-9-]*$`. The description says readers never parse it.

## R5. Checks JSON Schema cannot express (writer only)

- `languages[]` sorted by `englishName` ignoring case and accents, then `code`: the exported
  `compareIndexLanguages` (`Intl.Collator('en', { sensitivity: 'base' })`, then code units on `code`), used by the
  check and by the publisher, so they agree and the result does not depend on the server's locale. Changed by spec 033
  (CLT-264); before, both used a plain code-unit comparison, which listed `isiZulu` and `Éwé` after `Zulu`.
- `apps[i].id === appId(engine, book, langCode)`.
- Both run in `validateV2Index` / `validateV2LanguageFile` after the schema passes, with the same `{ path, message }`
  issue shape. Readers (the app) never need them.

## R6. Tiers

- An app without a book is two-tier (`engine` + `lang`); a book app is three-tier (`engine` + `core` + `lang`): core
  packs exist only with a book (`uploadFieldsSchema`, kind `core`, requires `bookSlug`). In the schema: `contains`
  with `minContains`/`maxContains` (one `engine`, one `lang`, at most one `core`), and `if book is null then no core,
  else one core`. Pack order in the array carries no meaning.

## R7. Path rules

- `id` and `code` arguments must match `^[A-Za-z0-9][A-Za-z0-9_-]*$` (content item ids are UUIDs, codes are slugs);
  anything else throws, so a path can never leave its folder.
- `packFilePath(id, rel)`: leading `/` is dropped (the POC writer did the same, `f.path.replace(/^\//, "")`); an empty
  path, a `\`, or an empty, `.` or `..` segment throws.
- `appKey`/`appId` live in the same module, since they are the other string rules of the format.

## R8. Types vs schema drift (AC13)

- **Decision**: hand-written types plus a drift test. For each object (`index`, `language entry`, `language file`,
  `app`, `icon`, `pack`, `pack manifest`, `pack file`) the test holds a `ShapeOf<T>` constant: a record keyed by
  exactly `keyof T` (compile-time: missing or extra keys fail `npm run typecheck`) whose values are JSON type names
  computed from the TypeScript property type (`'string'`, `'integer'`, `'boolean'`, `'array'`, `'object'`,
  `'string|null'`). At run time it checks the schema's `properties` keys, `required`, each property's `type` and every
  enum (`DIRECTIONS`, `ORIENTATIONS`, `USER_TYPES`, `PACK_KINDS` from the types module) against the schema.
- **Rejected**: generating types (`json-schema-to-ts`, a new dependency) and Ajv's `JSONSchemaType<T>` (forces the
  schema into TypeScript and Ajv's `nullable` keyword, which is not standard JSON Schema for the app's copy).

## R9. Pack manifest shape

- Copied exactly from `cl-parent-reactnative-app/src/features/offline/data/packDelivery/packFiles.ts`
  (`PackFile { path, size, md5, sha256 }`, `PackManifest { itemId, version, patchVersion, indexRel, files,
  totalBytes }`), all fields required, number types kept as JSON `integer`.
