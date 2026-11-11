# Data model: Languages MCP tools

No table, column or migration changes. The feature adds types only.

## `Language` (existing, `languages.types.ts`)

Returned by `languages_get`, `languages_update`, `languages_change_status`, inside `languages_list.languages` and
`languages_create.language`. Fields: `code`, `tagId`, `displayName`, `displayNameNative`, `languageInEnglishName`,
`description`, `createdAt` (ISO), `gamesInProduction`, `gamesInDevelopment`, `status` (`draft` | `active` |
`retired`), `allowedTransitions` (states), `script` (`Latin` | `Bengali` | `Arabic`), `direction` (`ltr` | `rtl`),
`counts` `{ graphemes, phonemes, words, sentences }`.

## `SeedFromTemplateResult` (existing)

`{ words: number, sentences: number }`: rows this run created.

## `TouchedField` (new, `src/features/mcp/mcp.registry.ts`)

`` `${string}Id` | `${string}Code` ``: the name of a write-log subject field. Runtime rule
`^[a-z][a-zA-Z0-9]*(Id|Code)$`, not `tokenId`. Known uses: `snapshotId` (library), `languageCode` (languages),
`manifestId` (planned, CLT-157).

## Write log line `mcp tool write` (extended)

```json
{ "msg": "mcp tool write", "tool": "languages_change_status", "tokenId": "…", "assetIds": [], "languageCode": "de", "ok": true }
```

`assetIds` is always present (a list); each named subject appears only when recorded: a string for one value, a list
for several. Never input, email or token.

## `ChangeStatusToolOptions<S, I, O>` (new, `src/shared/state-machine/state-machine.tools.ts`)

| Option | Type | Notes |
|---|---|---|
| `domain` | string | tool name `${domain}_change_status` |
| `noun` | string | "language", "review": title and description |
| `machine` | `StateMachine<S>` | enum, moves, labels, confirm texts |
| `id` | `z.ZodObject` | id input fields, e.g. `{ code }` or `{ reviewId }` |
| `changeStatus` | `(id: I, to: S) => Promise<O>` | the service call |
| `output` | `ZodType<O>` | output schema |
| `description?` | string | domain text placed first |
| `blockedTargets?` | `{ states: S[]; reason: string }` | refused for AI with FORBIDDEN |
| `subject?` | `{ field: TouchedField; of: (id: I) => string }` | recorded before the call |
| `requires?` | `Requires` | default `edit` |
| `destructive?` | boolean | default false |
