# Contract: languages MCP tools

All tools are served at `POST /api/mcp` (spec 021). Errors are tool errors `{ isError: true, code, message, details? }`.
Codes are normalised like REST (trimmed, lower case; `^[a-z0-9][a-z0-9-]*$`, ≤ 64).

| Tool | Requires | Annotations (readOnly, destructive, idempotent) | Input | Output | Errors |
|---|---|---|---|---|---|
| `languages_list` | read | true, false, true | `{ status?: ("draft"\|"active"\|"retired")[] }` (non-empty) | `{ languages: Language[] }` | VALIDATION |
| `languages_get` | read | true, false, true | `{ code }` | `Language` | VALIDATION, NOT_FOUND |
| `languages_create` | edit | false, false, false | `{ code, displayName, displayNameNative?, description?, script? = "Latin", direction? = "ltr", seedFromTemplate? = false }`, strict (no `status`) | `{ language: Language, seeded: { words, sentences } \| null }` | VALIDATION, CONFLICT (code taken; seed failed after create) |
| `languages_update` | edit | false, false, true | `{ code, displayName?, displayNameNative?, description?, script?, direction? }`, strict | `Language` | VALIDATION, NOT_FOUND |
| `languages_change_status` | edit | false, false, false | `{ code, status }` | `Language` | VALIDATION, NOT_FOUND, CONFLICT `details { from, to, allowed }` |
| `languages_seed_from_template` | edit | false, false, true | `{ code }` | `{ words, sentences }` | NOT_FOUND, CONFLICT (not in setup) |
| `languages_delete` | edit | false, true, false | `{ code }` | `{ deleted: true, code }` | NOT_FOUND, CONFLICT (`…; retire it instead`) |

Write tools log one `mcp tool write` line with `tool`, `tokenId`, `assetIds: []`, `languageCode`, `ok`.

## Refused move (example)

```json
{
  "isError": true,
  "code": "CONFLICT",
  "message": "Cannot change language \"de\" from retired to draft. From retired it can move to: active (Reactivate). Read the current state, …",
  "details": { "from": "retired", "to": "draft", "allowed": ["active"] }
}
```

## Builder contract (`changeStatusTool`)

- Name `${domain}_change_status`; title `Change a ${noun}'s status`; input `id.extend({ status: machine.schema }).strict()`.
- A blocked target: FORBIDDEN `Moving a <noun> to <state> is not available to AI clients: <reason>`; the service is not
  called.
- `InvalidTransitionError` from the service: same code and details, message extended with the allowed moves (or "is a
  final state").
