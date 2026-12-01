# Contract: gameplay data MCP tools (CLT-158, F22)

All tools are served at `POST /api/mcp` (spec 021) to MCP tokens only. A failing call answers the tool error
`{ isError: true, code, message, details? }`; the message ends with a next step. The catalogue in `docs/mcp-tools.md`
is the user-facing copy of this contract; the contract test keeps its `Requires` and `Annotations` lines equal to the
code.

## 1. What it is

Nine tools in one module (D17), `appsTools` in `src/features/apps/mcp/`: four reads (`apps_*` for the schema apps and
their active schema, `app_contents_*` for their documents) and five edits of documents. They call the services the
`/api/apps` routes use, so every rule is REST's. A **schema app** is a game whose gameplay data the CMS checks against a
JSON Schema; it is not a Manifest v2 language app (`ftm::spanish`).

## 2. Tools

Annotations are readOnly, destructive, idempotent.

| Tool | Requires | Annotations | Input (strict) | Output | Errors |
|---|---|---|---|---|---|
| `apps_list` | read | true, false, true | `{}` | `{ apps: AppSummary[] }` | VALIDATION |
| `apps_get_schema` | read | true, false, true | `{ appId }` | `SchemaVersion` | VALIDATION, NOT_FOUND |
| `app_contents_list` | read | true, false, true | `{ appId, language? }` | `{ contents: ContentSummary[] }` | VALIDATION, NOT_FOUND |
| `app_contents_get` | read | true, false, true | `{ appId, contentId, schemaRevision?, path? }` | `Content` + `DocumentSlice` | VALIDATION, NOT_FOUND |
| `app_contents_create` | edit | false, false, false | `{ appId, name, language, data, schemaRevision? }` | `WrittenContent` | VALIDATION, NOT_FOUND, CONFLICT |
| `app_contents_update` | edit | false, false, false | `{ appId, contentId, name?, language?, data?, path?, value?, schemaRevision?, basedOnVersionId? }` | `WrittenContent` | VALIDATION, NOT_FOUND, CONFLICT |
| `app_contents_delete` | edit | false, true, false | `{ appId, contentId }` | `{ appId, contentId, deleted: true }` | VALIDATION, NOT_FOUND |
| `app_contents_prepare_version` | edit | false, false, true | `{ appId, contentId, schemaRevision, fromVersionId?, path? }` | `PreparedVersion` + `DocumentSlice` | VALIDATION, NOT_FOUND |
| `app_contents_resolve` | edit | false, false, false | `{ appId, contentId, schemaRevision? }` | `WrittenContent` | VALIDATION, NOT_FOUND, CONFLICT |

Ids are UUIDs; `schemaRevision` an integer of at least 1; `name` 1 to 100 characters (trimmed); `language` 1 to 64;
`data` a JSON object (a record: REST's `jsonObject` is a custom check JSON Schema can't describe); `path` a JSON pointer
of at most 2,048 characters.

## 3. Shapes

| Shape | As | Notes |
|---|---|---|
| `AppSummary` | `GET /api/apps` | `id`, `name`, `url`, `schemaVersion`, `contentCount`, dates, `schemaRevision`, `latestSchemaRevision`, `schemaStatus` |
| `SchemaVersion` | `GET /api/apps/:id/schema` | Summary fields, `definition`, `compiled` (what `data` is checked against), `publicSchema`, `warnings`, `versionSuggestion` |
| `ContentSummary` | `GET /api/apps/:id/contents` | `id`, `appId`, `name`, `langCode`, `schemaVersion`, dates, `publicUrl` (absolute), `schemaRevision`, `versions` (live, one per revision), `schemaOutdated`, `referencesOutdated`, `previousReleaseEdit`, `publicStatus` |
| `Content` | `GET /api/apps/:id/contents/:contentId` without `data` | `ContentSummary` + `version`, `resolvedAt`, `outdatedReferences`, `createdBy`, `updatedBy` |
| `DocumentSlice` | section 4 | `path`, `type`, `bytes`, `limitBytes`, `truncated`, and `data`, or `outline`, `count`, `hint` |
| `WrittenContent` | `Content` + `bytes` | The document's data is left out (PIN P3) |
| `PreparedVersion` | `POST .../versions/prepare` without `data` | `schemaRevision`, `schemaVersion`, `basedOnVersionId`, `ok`, `issues` (every problem) |

Undeclared fields never leave the server (the registry checks every output against its schema). Text people typed
(app names, document names, documents, outline keys) ends its description with the core's `TYPED_TEXT`.

## 4. Large documents (D16, PIN P2)

- `path` is an RFC 6901 pointer (`src/shared/json-pointer.ts`): `""` or no path is the whole document, `/Levels/0` the
  first level; `~1` stands for `/` and `~0` for `~` in a key. Only own keys count. An array index has no leading zero;
  `-` is not supported.
- `bytes` is the size of the value at `path` as compact JSON in UTF-8. At most `MCP_MAX_RESULT_BYTES` (default 262,144,
  `limitBytes`): `truncated: false` and the value as `data`. Above it: no `data`, `truncated: true`, `count` (its
  children), `outline` (the first 1,000 children in order: `path`, `key`, `type`, `bytes`, and `count` for an object or
  array) and `hint` ("Call <tool> again with path set to one of the outline's paths (for example "...")"). A single value
  above the limit has an empty outline, and the hint says it can't be read under that limit.
- A pointer that names nothing is `NOT_FOUND` with a message saying what is there instead ("No value at "/Levels/150":
  the value at "/Levels" is an array of 150 items (its indices are 0 to 149)") and the next step "Call <tool> with a
  shorter path (or none) and take a path from its outline". A malformed pointer is `VALIDATION`.
- An answer carries its data twice (structured content and its JSON text), so it can be about twice the limit.

## 5. Writes, refusals, next steps and permissions

- **Create** (`POST /api/apps/:id/contents`): a first version for the target revision (the active one by default).
- **Update** (contract §8.3 "PATCH rules" of spec 017): `data`, or a language change, writes one version for the target
  revision; a rename alone writes none; a revision or a base version without data is `VALIDATION`. **Path change (PIN
  P5)**: with `{ path, value }` the tool reads the document as `app_contents_get` shows it for the same `schemaRevision`,
  replaces the value at `path` (it must be there: never adds; `""` refused), and saves the whole document through the
  PATCH path with `basedOnVersionId` set to the version it read. With `path`, `data` and `basedOnVersionId` are refused,
  and `value` is required (null is a value). `basedOnVersionId` with `data` must be a version of the document and is
  recorded, but isn't checked to be the newest: the later of two edits wins. Without `schemaRevision`, a path change is
  saved for the active revision, even when `get` shows an older revision's version (`schemaOutdated`).
- **Size (T005)**: a document a create or an update would save is at most 5 MB as compact JSON (5,242,880 bytes),
  REST's body limit for `/api/apps`; a bigger one, whole or after a path change, is `VALIDATION` and nothing is saved.
- **Delete**: the document and all its versions; its public URL answers 404. `destructiveHint` is set by hand (PIN P6):
  the registry asks for it only for `<one-word domain>_delete` names.
- **Prepare** (`POST .../versions/prepare`): a copy of a version (the shown one, or `fromVersionId`) checked against
  `schemaRevision`; nothing stored. It is an `edit` tool because REST keeps it for editors, so it is logged as a write and
  counts towards `MCP_WRITE_RATE_MAX`.
- **Resolve** (`POST .../resolve`): the live version for the revision, re-resolved, saved as a new version
  (`source: "re-resolve"`).
- **Served at once (PIN P1)**: a write for the active revision changes what the document's public URL serves straight
  away, as the same write through REST does. The create, update and resolve descriptions say so.
- **Refusals (PIN P11)**: the service's 422s (`CONTENT_INVALID` with its first 50 problems as `{ path, message }` and the total in the message,
  `SCHEMA_REVISION_UNKNOWN`, `CONTENT_VERSION_UNKNOWN`) are `VALIDATION` with REST's message and details unchanged. The
  MCP core maps only codes it knows and would answer `INTERNAL`; the mapping lives in the apps tools.

| Refusal | Code | Next step |
|---|---|---|
| Unknown app | NOT_FOUND | Call `apps_list` for the schema app ids |
| Unknown app or no schema (`apps_get_schema`) | NOT_FOUND | Call `apps_list` (each app's `schemaRevision`, null without a schema; only an admin saves one) |
| Unknown document, or no version for a revision | NOT_FOUND | Call `app_contents_list` with the app id; for a path change that names a revision, also: prepare a version for it, then update with its data (T007) |
| A read pointer that names nothing | NOT_FOUND | Call the same tool with a shorter path and take one from its outline |
| A path change that names nothing | NOT_FOUND | Call `app_contents_get` to see what is there; to add, send the whole document as `data` |
| Document refused by the schema (`CONTENT_INVALID`) | VALIDATION | Fix the document where the details point; `apps_get_schema` gives the schema |
| Unknown revision (`SCHEMA_REVISION_UNKNOWN`) | VALIDATION | Leave `schemaRevision` out, or call `apps_list` for `schemaRevision` and `latestSchemaRevision` |
| Unknown base or source version (`CONTENT_VERSION_UNKNOWN`) | VALIDATION | Call `app_contents_get` for `version.id`, or leave it out |
| Unknown language | VALIDATION | (the generic hint) |
| A document above 5 MB (5,242,880 bytes as compact JSON), whole or after a path change (T005) | VALIDATION | (the generic hint) |
| Name taken in that language | CONFLICT | Choose another name, or change the existing document (`app_contents_list` shows the names) |
| No live version for the revision (resolve) | CONFLICT | `app_contents_prepare_version`, then `app_contents_update` with its data |
| An `upload` token, or a contributor's `edit` token, on an edit tool | FORBIDDEN | (the core's) |

- **Write log**: one `mcp tool write` line per call of an edit tool, refused calls included: `tool`, `tokenId`,
  `assetIds: []`, `appId`, `contentId` (the create's once it exists), `ok`.

## 6. No app or schema management

On REST, creating, changing or deleting an app and saving, activating, checking, importing or reloading a schema are
admin-only, and an MCP token never acts as an admin. No tool does any of them: the contract scenario fails on a write
tool named `apps_…` or a tool name containing `activate`, `import`, `reload` or `schema_version`, and checks the
`app_contents_` write tools are exactly the five above; `apps.tools.guard.service.feature` builds the tools on services
that record every call and fails if any tool calls an admin method.

## 7. Open questions (PIN)

Each is on its default; Bernhard kept them all as built on 2026-12-01. The ones marked Miguel are his to confirm.

| # | Question | Default (as built) | Who decides |
|---|---|---|---|
| P1 | CLT-226: a guard beyond `edit`, since a write for the active revision is served on the public URL at once? | No extra guard: the tools do what REST already lets the same token do; the descriptions say a write is served at once | Miguel |
| P2 | The size limit and the outline | `MCP_MAX_RESULT_BYTES` (262,144) on the selected value's compact JSON; above it an outline of its direct children (first 1,000) and a hint. One call per item of a big array (150 for FTM English, against 120 requests a minute); array ranges would be a later ticket | Miguel |
| P3 | What the write tools send back | The document without `data`, with `bytes`; `prepare_version` returns `ok`, `issues` and the copy under the limit | Bernhard (kept) |
| P4 | The 1 MB round trip vs the limit | One create in; read back in parts following the outlines; the test document has 5 levels under the limit; no test raises it | Bernhard (kept) |
| P5 | `{ path, value }` | Replaces an existing value only; reads what `get` shows for the same revision; records that version as `basedOnVersionId`; no lock (the later edit wins, as REST) | Miguel |
| P6 | The delete check | `destructiveHint` by hand, asserted by a scenario; the registry's check not widened (a core change) | Bernhard (kept) |
| P7 | The pointer helper | `src/shared/json-pointer.ts`, as the ticket names it (`src/shared/` had only folders; `data/` would fit too); `apps.definition.ts` keeps its own helpers | Bernhard (kept) |
| P8 | Names and the language field | The ticket's names; inputs `language`, results `langCode`; every description says "schema app", not a Manifest v2 language app. Whether CLT-236's names are settled | Miguel |
| P9 | How the tools reach the service | `appsModule` hands out `service` and `versions`; `buildCms` registers `appsTools` with them | Bernhard (kept) |
| P10 | How to try the tools | A token from the tokens page and the ticket's `mcp.sh` (with `data=@file` and `roundtrip`) | Bernhard (kept) |
| P11 | The 422s the core maps to `INTERNAL` | Mapped to `VALIDATION` inside the apps tools; the core unchanged (one line there, any 422 → `VALIDATION`, would cover future tools) | Bernhard (kept) |

## 8. Known limitations (not requirements)

1. A full read of a big array takes one call per item: FTM English's 150 levels are 150 reads, more than
   `MCP_RATE_MAX` allows in a minute (P2). Editing one level is three calls.
2. A document can't be moved to a new schema revision with `{ path, value }` before it has a version for that revision
   (the change reads what `get` shows for it): send the prepared copy as `data`, which the client must put together
   whole (P5). And without `schemaRevision`, a path change on a document with no version for the active revision
   reads the newest older one and saves for the active one (T009).
3. No lock: of two edits at the same time the later wins, as on REST (P5).
4. An answer carries its data twice, so it can be about twice `MCP_MAX_RESULT_BYTES` on the wire.
5. `app_contents_prepare_version` is logged as a write and counts towards `MCP_WRITE_RATE_MAX` though it stores
   nothing (the registry's rule for every non-read tool); its `issues` list every problem, as REST does, without a cap.
6. The 422 mapping lives in the apps tools (P11): a future tool of another feature whose service answers a 422 with its
   own code would again get `INTERNAL` unless it maps it too.
7. An input the schema refuses is logged without its subject (the registry's behaviour for every tool).
8. The registry's delete check misses names with a two-word domain such as `app_contents_delete` (P6).
9. An outline lists at most 1,000 children. An array's other items can be read by index (the hint gives the range),
   but an object's keys past the first 1,000 can't be found through MCP, and the hint says so (T008). No FTM document
   comes near it.

## 9. Out of scope

- `app_contents_list_versions` and `app_contents_get_version` (the document's versions and history): deferred to the
  iteration with versioning by Miguel's Nov 20 audit. REST lists them (`GET .../contents/:contentId/versions`).
- App and schema management (section 6): admin-only on REST.
- JSON Patch (deferred by D16 until CLT-133 needs it); AI pre-populate (CLT-133); the structure editor (CLT-134); the
  build step (CLT-136); publishing (CLT-145); the shared MCP harness work (CLT-163); the language app list tools
  (CLT-236); the audit log (CLT-186, CLT-187).
- Any change to the React app or `cl-cms-infra-tofu`; `docs/openapi.yaml` (no REST change).
