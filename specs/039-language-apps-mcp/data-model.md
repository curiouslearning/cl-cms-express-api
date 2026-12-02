# Data model: Language app list MCP tools

No storage changes. The tools read and write the spec 035 rows through the spec 035 service.

## Tool inputs

| Tool | Input |
|---|---|
| `language_apps_list` | `{ language }` |
| `language_apps_set_state` | `{ language, appKey, state: "on" \| "off" \| "removed" }` |
| `language_apps_set_title` | `{ language, appKey, title: string (≤ 200 once trimmed) \| null }` |
| `language_apps_set_order` | `{ language, appKeys: appKey[] (≤ 500) }` |
| `language_apps_reset` | `{ language, appKey }` |

All strict: an unknown field is `VALIDATION`. `language`: the languages code schema (trimmed, lower case). `appKey`:
`<engine>` or `<engine>:<book>`, lower-case letters, digits, hyphens, ≤ 200 characters.

## Tool output (every tool)

`LanguageAppList` (spec 029): `{ langCode, apps: LanguageApp[], visibleCount }`, `LanguageApp` =
`{ appKey, appId, engineSlug, bookSlug, state, title, defaultTitle, isDefaultTitle, order, packs, icon, engine,
problems, visible }`, as `GET /api/languages/:code/apps` answers.

## Write log line

`{ msg: "mcp tool write", tool, tokenId, assetIds: [], languageCode, appKey, ok }`; `appKey` is a string for one key
and a list for the order.
