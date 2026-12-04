# Data Model: One gameplay data schema per engine

## Table `apps` (existing; one column and one constraint added)

| Column | Type | Notes |
|---|---|---|
| `engine_slug` | `text`, nullable | The engine whose gameplay data schema this app holds; null = not linked. No foreign key (spec 008): the service checks the engine. |

- Constraint `apps_engine_slug_unique` UNIQUE (`engine_slug`): an engine has at most one app; NULLs are distinct.
- Every existing row keeps `engine_slug = NULL`.
- Down: drop the constraint and the column, `-- guard: column apps.engine_slug` (data loss once an app is linked).

## Repository (`AppsRepository`)

- `AppRecord` gains `engineSlug: string | null` (inferred).
- `AppPatch` may set `engineSlug`.
- `insertApp` / `updateApp` add the outcome `EngineTaken = 'engine-taken'` (another app has that engine), checked
  atomically with the write (constraint in Postgres, the same synchronous step in the mock). An app re-linked to its
  own engine is not a conflict.
- `findAppByEngine(engineSlug): Promise<AppRecord | undefined>`.

## API types

- `AppSummary.engineSlug: string | null` (so also `App`).
- `EngineGameplaySchema` (engines feature, read model):

```ts
interface EngineGameplaySchema {
  engineSlug: string;
  app: { id: string; name: string; schemaStatus: SchemaStatus; schemaRevision: number | null; latestSchemaRevision: number | null } | null;
  schema: SchemaVersion | null;
}
```

## Inputs

- `POST /api/apps`: `engineSlug?: string` (trimmed, 1..64).
- `PATCH /api/apps/{id}`: `engineSlug?: string | null`.
