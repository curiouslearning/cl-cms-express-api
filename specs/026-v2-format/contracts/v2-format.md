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
- **Order**: `languages[]` by `englishName`, then `code`; `apps[]` in display order.

## Path rules (`src/features/v2-format/v2-format.paths.ts`)

| Function | Result |
| --- | --- |
| `indexPath()` | `static/v2/index.json` |
| `languagePath(code)` | `static/v2/languages/<code>.json` |
| `packManifestPath(id)` | `static/packs/<id>/manifest.json` |
| `packFilePath(id, rel)` | `static/packs/<id>/files/<rel>` (leading `/` dropped) |
| `iconPath(id)` | `static/icons/<id>.png` |
| `appKey(engine, book)` | `<engine>` or `<engine>:<book>` |
| `appId(engine, book, langCode)` | `<appKey>::<langCode>` |
