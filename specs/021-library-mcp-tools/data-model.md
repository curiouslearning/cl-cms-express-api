# Data Model: MCP server core + language library MCP tools

**No table, column or migration is added.** Everything below is in-memory shape or a repository method.

## Tool context

```ts
type TokenPermission = 'upload' | 'edit';            // from mcp-tokens
type Requires = 'read' | 'upload' | 'edit';
interface ToolContext {
  user: CurrentUser;        // email, role (already capped: lowerRole(owner.role, TOKEN_ROLE[permission]))
  role: Role;               // = user.role
  tokenId: string;
  permission: TokenPermission;
  publicBase: string;       // absolute origin for URLs in results: PUBLIC_API_BASE, else the /api/mcp request origin
  ownerKey: string;         // owner's email, lowercased: the rate-limit key (tokenId is only logged)
  touched: (assetIds: readonly string[]) => void;   // handlers report affected ids for the write log
}
```

## ToolDefinition (src/features/mcp/mcp.registry.ts)

```ts
interface ToolDefinition<I, O> {
  name: string; title: string; description: string;
  inputSchema: ZodType<I>; outputSchema: ZodType<O>;
  annotations: { readOnlyHint: boolean; destructiveHint: boolean; idempotentHint: boolean };
  requires: Requires;
  handler: (ctx: ToolContext, input: I) => Promise<O>;
}
interface ToolModule { tools: readonly RegisteredTool[] }   // RegisteredTool = a ToolDefinition with its I/O erased by defineTool()
```

(The registry stores tools type-erased at the boundary behind a `defineTool<I, O>(def)` helper so call sites stay
typed and no `any` appears.)

## Tool error

```ts
type ToolErrorCode = 'VALIDATION' | 'NOT_FOUND' | 'CONFLICT' | 'REFERENCED' | 'FORBIDDEN' | 'INTERNAL';
interface ToolError { isError: true; code: ToolErrorCode; message: string; details?: unknown }  // details: Zod issues, usages, conflicts
```

## HTTP layer

```ts
type Access = 'public' | 'signed-in' | 'session' | 'token';   // 'token' is used only by the /api/mcp mount
interface McpConfig { enabled: boolean; rateMax: number; writeRateMax: number }   // MCP_ENABLED, MCP_RATE_MAX=120, MCP_WRITE_RATE_MAX=30
createMcpServer(registry: McpRegistry, ctx: ToolContext): { server: Server; transport: StreamableHTTPServerTransport }
// result: { structuredContent, content: [{ type: 'text', text: JSON.stringify(structuredContent) }], isError? }
```

`res.locals.mcpCtx` holds the ctx set by the `'token'` guard. Two `createRateLimiter` instances (60 s windows) key on
`ctx.ownerKey`. No state is kept between requests besides the in-memory rate counters.

## Reference resolver (library MCP module)

```ts
type Resolution = { kind: 'resolved'; id: string } | { kind: 'ambiguous'; candidates: string[] } | { kind: 'unresolved'; reason: string };
interface ReferenceForm { name: string; accepts(value: unknown): boolean; resolve(ctx, language: string, value: unknown): Promise<Resolution> }
// registered per asset type; word segments: sound id | grapheme id/text | { grapheme, phoneme }
// grapheme sounds: phoneme id/label; syllables, sentences: id/key/text. Storage unchanged: word_segments.sound_id.
```

## Asset identifier and adapter

```ts
type AssetRef = { id: string } | { key: string };    // exactly one
interface AssetTypeAdapter<T extends AssetType> {
  type: T;
  createSchema: ZodType; updateSchema: ZodType; itemSchema: ZodType;   // reused/extended from *.validation.ts
  naturalKey: (item) => string;            // text, or label for phoneme
  create(ctx, input): Promise<{ id: string; view: unknown }>;
  update(ctx, id, input): Promise<{ view: unknown }>;
  delete(ctx, id): Promise<void>;          // throws REFERENCED etc.
  findByNaturalKey(language, key): Promise<ExistingRow | undefined>;
  plan(language, items): Promise<PlanItem[]>;     // resolves references, validates, classifies
  audio?: { target: 'asset' | 'sound'; put; remove };    // word, syllable, sentence: asset; grapheme: sound
  image?: { put; remove };                               // grapheme only
}
```

## UpsertPlan

```ts
interface UpsertPlan {
  created: { naturalKey: string; item: NormalisedItem }[];
  changed: { key: string; before: Fields; after: Fields }[];   // key = registry key
  unchanged: number;
  conflicts: { item: unknown; index: number; reason: string }[];
  planHash: string;     // sha256 hex over canonical JSON of the above (+ unchanged keys), see research R7
}
```

`before`/`after` hold only the fields that differ plus identifying ones (`text`; `gloss`, `tags`, `segments` as text
labels; a grapheme's `sounds` as phoneme labels; a phoneme's `ipa`).

## New repository methods and the unit of work (the only persistence change)

| Port | Method | Notes |
|---|---|---|
| `LibraryRepository` | `findAssetByKey(key): Promise<LibraryAssetRecord \| undefined>` | live rows only |
| `TextAssetRepository` | `insertMany(rows, tx)`, `updateMany(patches, tx)` | syllables, sentences; own table only |
| `PhonicsRepository` | `insertPhonemes/updatePhonemes`, `insertGraphemes/updateGraphemes`, `insertGraphemeSounds`, `insertWords/updateWords`, `insertWordSegments` (each `(rows, tx)`) | one table per method |
| `UnitOfWork` (`src/shared/data/`) | `run<T>(fn: (tx: UnitTx) => Promise<T>): Promise<T>` | commit on resolve, undo every write through `tx` on reject (mock `atomic`/`MockUnit`; Postgres `db.transaction`) |

No batch method writes the registry or any other table (research R18); the registry is written by the workflow through
the existing `AssetRegistryWriter` with the same `tx`. A batch method that cannot write item *n* throws
`BatchError { index, reason: 'taken' | 'missing' | 'not-found' }`, which rejects the unit and rolls back everything.
No delete op exists. Records are the existing `*Record` types.

## UpsertAssetsWorkflow

`apply(adapter, { language, type, items, expectedPlanHash }): Promise<{ plan, createdIds, changedIds }>` in `src/features/library/mcp/library.upsert.workflow.ts`;
steps `lockAndReplan` -> `resolveReferences` -> `writeAssets` -> `writeSoundsAndSegments` -> `writeRegistryEntries` -> `collectTouched`
(plan.md "Workflow class"). Inputs and result are plain data.

## Write log line

```json
{ "level": "info", "msg": "mcp tool write", "tool": "library_create_asset", "tokenId": "…", "assetIds": ["…"], "ok": true }
```
