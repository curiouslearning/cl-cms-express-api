# Data model: MCP admin tools (#113)

No stored data changes; no migration.

## Token principal (`mcp-tokens`)

| Field | Type | Note |
|---|---|---|
| `tokenId` | string | unchanged |
| `permission` | `upload` \| `edit` | unchanged |
| `user` | `CurrentUser` | role capped by the permission (unchanged) |
| `ownerRole` | `admin` \| `user` \| `contributor` | **new**: the owner's current role, uncapped, read on every request |

## Tool context (`mcp`)

`ToolContext` gains `ownerRole` (copied from the principal). `role` stays the capped role.

## Permission levels

| `requires` | Who may call |
|---|---|
| `read` | every token |
| `upload` | every token |
| `edit` | an `edit` token whose capped role is an editor role |
| `admin` (**new**) | an `edit` token whose owner's current role is `admin` |
