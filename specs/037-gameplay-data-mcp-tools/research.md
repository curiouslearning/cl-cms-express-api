# Research: Gameplay data MCP tools

Decisions made while CLT-158 was built (2026-12-01), with what was considered.

## R1. One service for REST and the tools (PIN P9)

- **Decision**: `appsModule` hands out the service and the schema versions service it mounts the routes on;
  `buildCms` registers `appsTools` with them.
- **Why**: the apps service keeps a bounded cache of compiled validators and adopts the previous release's last write
  before writing (contract §8.3.4 of spec 017). A second service built from the same repository would compile its own
  validators and could drift from REST.
- **Considered**: building the service inside the tools from the same deps, as CLT-159 did for features whose services
  are cheap and stateless.

## R2. The size limit is measured on the selected value (PIN P2, D16)

- **Decision**: `MCP_MAX_RESULT_BYTES` (default 262,144) on the compact JSON (UTF-8) of the value at `path`; above it,
  no `data` and an outline of its direct children (each with its pointer, key, type, size and child count; the first
  1,000) and a hint naming the tool to call again.
- **Why**: D16 asks for a slice by pointer and an outline; the child pointers let a model walk the document without
  escaping keys itself, and the sizes let it see where the bulk is. FTM English (263,340 bytes) is just above the
  default, so the whole document and its `/Levels` come back as outlines and each level whole.
- **Considered**: array ranges (`/Levels` items 0 to 49; not in D16, a later ticket if one call per level is too
  slow); measuring the whole result (the document's metadata is small and fixed); pretty-printed sizes (what is on disk,
  not what is sent).

## R3. Writes leave the document out (PIN P3)

- **Decision**: create, update and resolve return the document's detail without `data`, with its size as `bytes`.
- **Why**: a 1 MB create would otherwise send 1 MB back, twice (structured content and text), above the read limit
  the reads keep to.
- **Considered**: returning REST's whole answer (simple, but unbounded); returning the slice of what changed (the
  change's pointer is only known for a path change).

## R4. A path change replaces, from what `get` shows (PIN P5, D16)

- **Decision**: `{ path, value }` reads the document as `app_contents_get` shows it for the same `schemaRevision`,
  replaces an existing value, and saves the whole document through REST's PATCH path, recording the version it read as
  `basedOnVersionId`. `basedOnVersionId` isn't accepted with `path`; `""` is refused (send `data`).
- **Why**: one path for every save keeps REST's rules (the check, resolution, one immutable version). Replacing only
  what is there keeps a change predictable; adding is a whole-document save.
- **Considered**: JSON Patch (deferred by D16 until CLT-133); an "add" form (`-`, new keys); an optimistic lock on
  `basedOnVersionId` (REST has none: the later edit wins there too).

## R5. The 422s become `VALIDATION` inside the tools (PIN P11)

- **Decision**: the apps tools turn an `AppError` with status 422 into a `VALIDATION_ERROR` with the same message and
  details, with a next step per code (`CONTENT_INVALID`, `SCHEMA_REVISION_UNKNOWN`, `CONTENT_VERSION_UNKNOWN`).
- **Why**: the core's `mapThrown` knows codes like `VALIDATION_ERROR` and any 409, not a 422 with its own code, so
  "invalid `data` is refused with the same messages as REST" would have answered `INTERNAL`. No other tool met a 422
  before (only the apps, schema versions and revisions services throw them).
- **Considered**: one line in the core (any 422 → `VALIDATION`), which would cover future tools too: a core change
  outside this ticket, left for Bernhard to ask for.

## R6. `data` is a record in the tool schemas

- **Decision**: the tools' `data` is `z.record(z.string(), z.unknown())`, not REST's `jsonObject`.
- **Why**: `jsonObject` is a `z.custom` check; the registry turns every tool schema into JSON Schema at start-up and
  refuses a custom type (found when the edit tools were first registered). A record is the same rule: an object, never an
  array or null.

## R7. The 1 MB test document has a few big levels (PIN P4)

- **Decision**: the round-trip scenario builds a document of at least 1 MB from the starter levels, with its puzzles
  repeated into 5 levels of about 210 KB, creates it over HTTP and reads it back following the outlines (15 reads).
- **Why**: FTM's schema puts no limit on puzzles per level, so each level fits under the limit and the read-back is a
  handful of calls; a document of many small levels would take one call per level. FTM's real English file isn't in
  the repository; the try-out copy (`ftm-english-1mb.json`, built the same way from it) stays with the ticket.
- **Considered**: raising the limit in the test (it would no longer show the parts); FTM English four times over (600
  levels, 600 reads).

## R8. The pointer helper is shared; the apps feature keeps its own builders (PIN P7)

- **Decision**: `src/shared/json-pointer.ts` (parse, read, replace, child pointer, check), with unit scenarios;
  `apps.definition.ts` keeps `escapeKey`, `childPointer` and its unescape.
- **Why**: the ticket names the shared file; the definition helpers build pointers into schema definitions and work.
- **Considered**: moving the definition helpers onto the shared file (a refactor outside the ticket);
  `src/shared/data/json-pointer.ts` (closer to the folder layout).

## R9. The no-admin guard records what the tools call

- **Decision**: besides the name checks in the contract scenario, a service scenario builds the tools on services that
  record every method called and calls each tool once.
- **Why**: a name check alone can't see a read tool that calls an admin method; the type of `AppsToolsDeps` (a `Pick`)
  stops it at compile time, and the scenario at run time.
