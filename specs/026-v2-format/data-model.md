# Data model: v2 device files (spec 026)

All fields are required; every object refuses unknown fields in the writer schema.

## V2Index (`static/v2/index.json`)

| Field | Type | Rule |
| --- | --- | --- |
| schemaVersion | `2` | const |
| revision | integer | >= 1 |
| publishedAt | string | ISO 8601 UTC, ends in `Z`; a real date and time (month 01-12, day valid for the month, hour 00-23) |
| languages | V2IndexLanguage[] | sorted by `englishName` ignoring case and accents, then `code` (writer check; spec 033) |

## V2IndexLanguage

| Field | Type | Rule |
| --- | --- | --- |
| code | string | slug `^[a-z0-9][a-z0-9-]*$` |
| name, nativeName, englishName, script | string | non-empty |
| direction | `ltr` \| `rtl` | |
| appCount | integer | >= 1 |

## V2LanguageFile (`static/v2/languages/<code>.json`)

| Field | Type | Rule |
| --- | --- | --- |
| schemaVersion | `2` | const |
| revision | integer | >= 1 |
| langCode | string | slug; equals `<code>` of the path |
| apps | V2App[] | array order = display order |

## V2App

| Field | Type | Rule |
| --- | --- | --- |
| id | string | `<engine>[:<book>]::<langCode>`; opaque to readers; writer checks it matches |
| engine | string | slug (no `:`) |
| book | string \| null | slug (no `:`) or null |
| title | string | non-empty |
| url | string | absolute `http(s)` URL from the engine template, no `{…}` left |
| orientation | `portrait` \| `landscape` \| `auto` | |
| userType | `child` \| `parent` \| `both` | |
| cacheable | boolean | |
| icon | V2Icon | required |
| packs | V2Pack[] | one `engine`, one `lang`; one `core` iff `book` is a string |

## V2Icon

| Field | Type | Rule |
| --- | --- | --- |
| path | string | `static/icons/<id>.png` (bucket-relative) |
| size | integer | bytes, >= 1 |
| sha256 | string | 64 lowercase hex |

## V2Pack

| Field | Type | Rule |
| --- | --- | --- |
| kind | `engine` \| `core` \| `lang` | |
| id | string | content item id (`^[A-Za-z0-9][A-Za-z0-9_-]*$`) |
| size | integer | total bytes of the extracted files, >= 0 |

## PackManifest (`static/packs/<id>/manifest.json`), identical to the app's type

| Field | Type |
| --- | --- |
| itemId | string (`^[A-Za-z0-9][A-Za-z0-9_-]*$`, as a pack id) |
| version | integer (>= 1) |
| patchVersion | string |
| indexRel | string (pack file path rule, see the contract) |
| files | PackFile[] (`path` string with the pack file path rule, `size` integer >= 0, `md5` 32 hex, `sha256` 64 hex) |
| totalBytes | integer >= 0 |
