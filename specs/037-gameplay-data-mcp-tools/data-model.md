# Data Model: Gameplay data MCP tools

## Stored

Nothing new: no migration, no new table or column. The tools read and write through the apps service: documents
(`app_contents`), their immutable versions (`app_content_versions`) and references, and the schema versions (read only).

## Tool shapes (in memory)

The full field lists are in the [contract](contracts/gameplay-data-mcp-tools-contract.md#3-shapes).

| Shape | From | Notes |
|---|---|---|
| AppSummary | `AppsService.listApps` | as REST |
| SchemaVersion | `SchemaVersionsService.getActive` | as REST; `compiled` is what `data` is checked against |
| ContentSummary | `AppsService.listContents` | as REST; `publicUrl` absolute |
| Content | `AppsService.getContent` | REST's detail without `data`, plus a DocumentSlice |
| WrittenContent | `createContent`, `updateContent`, `resolveContent` | REST's detail without `data`, plus `bytes` |
| PreparedVersion | `prepareContentVersion` | REST's answer without `data`, plus a DocumentSlice |

Lists are wrapped in an object (`{ apps }`, `{ contents }`): an MCP result is an object.

## A document slice (PIN P2)

| Field | When | Meaning |
|---|---|---|
| `path` | always | the pointer read (`""` = the whole document) |
| `type` | always | `object`, `array`, `string`, `number`, `boolean` or `null` |
| `bytes` | always | the value's compact JSON size in UTF-8 |
| `limitBytes` | always | `MCP_MAX_RESULT_BYTES` |
| `truncated` | always | `bytes > limitBytes` |
| `data` | not truncated | the value |
| `outline` | truncated | the first 1,000 children: `{ path, key, type, bytes, count? }` |
| `count` | truncated | how many children the value has |
| `hint` | truncated | the next call |

## A JSON pointer

RFC 6901: `""`, or `/` and segments; `~1` is `/` and `~0` is `~` inside a segment (decoded `~1` first). A segment of an
array is an index without a leading zero; `-` is refused. Only own keys of an object count.

## The write-log line

`mcp tool write`: `{ tool, tokenId, assetIds: [], appId, contentId?, ok }`. Inputs, emails and tokens are never
logged.
