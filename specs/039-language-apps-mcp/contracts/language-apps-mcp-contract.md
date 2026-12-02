# Contract: Language app list MCP tools (CLT-236)

Over `POST /api/mcp` (`tools/list`, `tools/call`). Errors are the core's: `{ isError: true, code, message, details? }`.

## 1. Tools

| Tool | Requires | Annotations (readOnly, destructive, idempotent) | REST twin |
|---|---|---|---|
| `language_apps_list` | read | true, false, true | `GET /api/languages/:code/apps` |
| `language_apps_set_state` | edit | false, false, true | `PUT /api/languages/:code/apps/:appKey/state` |
| `language_apps_set_title` | edit | false, false, true | `PUT /api/languages/:code/apps/:appKey/title` |
| `language_apps_set_order` | edit | false, false, true | `PUT /api/languages/:code/apps/order` |
| `language_apps_reset` | edit | false, true, true | `DELETE /api/languages/:code/apps/:appKey/override` |

Every tool returns the language's app list (after the change, for a write), as the `GET` answers it.

## 2. Errors

| Case | Code | Message / details |
|---|---|---|
| Input REST's schemas refuse (bad code, app key, state, title, unknown field) | `VALIDATION` | "The input does not match the tool schema", details = the Zod issues (REST's messages) |
| Order misses, repeats or invents an app | `VALIDATION` | REST's message and details |
| Unknown language | `NOT_FOUND` | "Language <code> not found" |
| App key with no app and no row | `NOT_FOUND` | "Language <code> has no app <key>" |
| `upload` token or contributor's `edit` token calls a write | `FORBIDDEN` | the core's text |

## 3. Write log

One `mcp tool write` line per write call: `tool`, `tokenId` and `ok`; once the input is valid, also `languageCode` and
`appKey` (a list for the order), recorded before the service runs. An input the schema refuses is logged without them
(inputs are never logged). Long app keys stay readable (slug-shaped runs are not masked).

## 4. Guarantees

- No tool publishes, previews, rolls back or changes pack versions; a change reaches learners at the next Publish.
- The row is stamped with the token owner's email.
