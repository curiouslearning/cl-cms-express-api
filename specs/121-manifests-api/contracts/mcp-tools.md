# MCP contract: Manifests in the API (#121)

To be added to `docs/mcp-tools.md` and DEVSPEC 28.5. Registered after `language-apps`. Count 56 → 58 (recount after
#113 merges).

## New tools

| Tool | Requires | Input | Output |
|---|---|---|---|
| `game_manifests_list` | read (any token) | `{ language?: code, purpose?: 'language'\|'study'\|'pilot'\|'other', maxItems?: 1-200 (default 50) }` | `{ items: GameManifestSummary[], total, truncated }` with `createdBy`/`updatedBy` as `{ userId, role, active } \| null` |
| `game_manifests_get` | read (any token) | exactly one of `{ id }` or `{ language }` (the language manifest); `includeChecks?: boolean` | `GameManifest` (as REST, people as above; `entries` and `available` capped at `maxItems` with `…Total`/`…Truncated`) |

Errors: `NOT_FOUND` (unknown id or language), `VALIDATION`.

## Changed tools (same names and input schemas)

| Tool | Change |
|---|---|
| `language_apps_list` | Built from the language manifest; optional `manifest` and per pack `newest` in the output |
| `language_apps_set_state`, `language_apps_set_title`, `language_apps_set_order`, `language_apps_reset` | Write the language manifest (same rules as the REST routes above); descriptions updated |
| `content_items_list`, `content_items_get` | Optional `pinnedBy`; the description of `newest` no longer says "what the next Publish would ship" |
| `requirements_list_missing` | Its "language's app entry for the game" comes from the manifest |
| `revisions_get_status` | Same shape; pending changes from manifests; `pending` carries the preview's optional `rollbackWarning` (apps capped at `maxItems`) |

## Not added (Q9, decided by George on 16 Dec 2026)

No tool creates, renames or deletes a manifest, adds a game to a non-language manifest, or moves a pin. Those arrive
with #122, where a token's edit lands in Development.
