# Contract: v2 device files (spec 026)

The machine-readable contract is the schema files; this page points at them.

- `src/features/v2-format/schema/index.schema.json`: `static/v2/index.json`
- `src/features/v2-format/schema/language.schema.json`: `static/v2/languages/<code>.json`
- `src/features/v2-format/schema/pack-manifest.schema.json`: `static/packs/<id>/manifest.json`
- Examples: `src/features/v2-format/examples/`

## Rules stated in the schema descriptions

- **Tolerant reader**: readers ignore fields they do not know. The writer schema is strict.
- **Versioning**: adding an optional field keeps `schemaVersion: 2`; removing, renaming or changing the meaning of a
  field means `schemaVersion: 3`.
- **App key / app id**: app key = `<engine>` or `<engine>:<book>`; app id = `<appKey>::<langCode>`, e.g.
  `ftm::spanish`, `crwp:cat::spanish`. No version in it; stable across publishes. Readers treat it as an opaque label
  and never parse it; a variant segment may be added later. Engine and book slugs never contain `:`.
- **URLs and paths**: `url` is a full URL built from the engine's URL template (the hosted game). `icon.path` and pack
  paths are relative to the environment's bucket base URL; no file contains a bucket URL. Pack files are found from the
  pack id: `static/packs/<id>/manifest.json`, then `static/packs/<id>/files/<path>`.
- **Icon**: required. When an app has no icon, the publisher (later ticket) uses the engine's default icon, then a
  general Curious Learning icon.
- **Order**: `languages[]` alphabetically by `englishName`, ignoring case and accents, then `code` (so `afrikaans`
  sorts before `Zulu`, and `Éwé` with the E names; spec 033, CLT-264);
  `apps[]` in display order. A language code appears once in the index and an app id once in its language file
  (writer checks).
- **Pack file paths** (`files[].path`, `indexRel`): relative to the pack folder, so the app's `installDir + path`
  never leaves the install folder: no leading `/`, no empty segment, no segment made only of dots (`.`, `..`, `...`),
  no `\`, control character, `?` or `#`. `itemId` uses the same pattern as a pack id. The schema patterns are the
  `PACK_FILE_PATH_PATTERN`, `ITEM_ID_PATTERN` and `SLUG_PATTERN` strings of `v2-format.paths.ts` (a test keeps them
  equal). `indexRel` may also be `""` when the pack has no entry file (most language packs; spec 028 decision A,
  CLT-204).
- **`publishedAt`**: `YYYY-MM-DDTHH:MM:SS[.fraction]Z` with month 01-12, day 01-31, hour 00-23, minute and second
  00-59; the writer also refuses a day the month does not have (e.g. `02-30`).

## Path rules (`src/features/v2-format/v2-format.paths.ts`)

| Function | Result |
| --- | --- |
| `indexPath()` | `static/v2/index.json` |
| `languagePath(code)` | `static/v2/languages/<code>.json` (`code` must be a slug) |
| `packManifestPath(id)` | `static/packs/<id>/manifest.json` |
| `packFilePath(id, rel)` | `static/packs/<id>/files/<rel>` (leading `/` dropped, then the pack file path rule) |
| `iconPath(id)` | `static/icons/<id>.png` |
| `appKey(engine, book)` | `<engine>` or `<engine>:<book>` (each a non-empty slug, else it throws) |
| `appId(engine, book, langCode)` | `<appKey>::<langCode>` (`langCode` a non-empty slug, else it throws) |
