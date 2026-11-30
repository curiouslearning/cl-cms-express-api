# Data Model: Game library MCP tools

## Stored

Nothing new: no migration, no new table or column. The tools read and write through the engines, content-items and
requirements services: an engine's `orientation` and `cacheable`, slug reservations (`engine_slugs`, `core_slugs`), a
version's `version_notes`.

## Tool shapes (in memory)

The full field lists are in the [contract](contracts/game-library-mcp-tools-contract.md#3-shapes).

| Shape | From | Notes |
|---|---|---|
| Engine | `EnginesService.get` | as REST |
| Core | `EnginesService.listCores` | as REST |
| EngineSlugReservation | `listEngineSlugs`, `reserveEngineSlug` | `engine` is null until the first upload |
| CoreSlugReservation | `listCoreSlugs`, `reserveCoreSlug` | as REST |
| InventoryVersion | `ContentItemsService.list`, `get`, `update` | REST's `ContentItem` + `newest` + `inLiveRevision` |
| RequirementList | `RequirementsService.get` | `savedAt` as an ISO string |
| CheckResult | `RequirementsService.check` | without matched items, as REST |

Lists are wrapped in an object (`{ engines }`, `{ cores }`, `{ engineSlugs }`, `{ coreSlugs }`, `{ contentItems }`):
an MCP result is an object.

## A pack slot

The versions of one engine, one book or one language pack: the same `kind`, `engineSlug`, `bookSlug` and `langCode`.
`newest` is `pickLiveVersion` over a slot (the highest version; the greater id on a tie).

## The write-log line

`mcp tool write`: `{ tool, tokenId, assetIds: [], engineSlug?, coreSlug?, contentItemId?, ok }`. A subject with one
value is a string, with several a list. Inputs, emails and tokens are never logged.
