# MCP tools

The CMS API exposes its operations to MCP clients as **tools**. A tool is one function of one feature, described by a
Zod schema, called through the registry in `src/features/mcp/`. This page is the catalogue and the rules every tool
follows. A contract test (`src/features/mcp/__tests__/mcp.contract.feature`) fails when a registered tool has no entry
below, when an entry names a tool that is not registered, when the `Requires` or `Annotations` line differs from the
tool's definition, or when no scenario carries the tool's `@tool:<name>` tag.

## Conventions

- **Names** are `<domain>_<verb>[_<noun>]` in snake_case, matching `^[a-z][a-z0-9_]{0,63}$`, unique across the server.
  A released name is public API: to rename a tool, add the new one and deprecate the old one.
- **Input** is parsed with the tool's Zod schema before the handler runs; the handler only sees parsed input.
- **Output** is `structuredContent`; URLs inside are absolute.
- **Annotations**: a `read` tool sets `readOnlyHint`; a delete tool (name `<domain>_delete[_<noun>]`) sets
  `destructiveHint`; a tool that is safe to repeat sets `idempotentHint`.
- **Writes** are logged once per call as `mcp tool write` with the tool, the token id, the affected asset ids
  (`assetIds`), any other subject the tool names (a snapshot's id as `snapshotId`, a language as `languageCode`, an
  engine as `engineSlug`) and whether it succeeded. Inputs, emails and tokens are never logged. This is the operational log, not an audit trail.

## Error codes

A failing call answers `{ isError: true, code, message, details? }`; the message ends with a sentence on what to do next.

| Code | Meaning |
|---|---|
| `VALIDATION` | The input is wrong; `details` lists each Zod issue with its path. |
| `NOT_FOUND` | No such tool, or no such asset. |
| `CONFLICT` | The state does not allow it (a duplicate, a changed library, a plan with conflicts). |
| `REFERENCED` | The asset is still used; `details` has `contentCount` and `usages` (at most 50, `truncated: true` when there are more; left out when they cannot be read). |
| `FORBIDDEN` | The token may not call this tool. A hidden tool and a missing one answer alike. |
| `INTERNAL` | An unexpected failure; the cause is logged, never returned. |

## Permission matrix

| `Requires` | `upload` token | `edit` token of an admin or user | `edit` token of a contributor |
|---|---|---|---|
| `read` | yes | yes | yes |
| `upload` | yes | yes | yes |
| `edit` | no | yes | no |

The owner's role is read on every call, so a demoted owner loses the edit tools at once, and a removed owner's token
authenticates to nothing.

## Catalogue entry format

Each tool has a heading `### \`tool_name\``, then these two lines (checked by the contract test), then free text:

    ### `domain_verb`

    - **Requires**: `read`
    - **Annotations**: readOnly=true, destructive=false, idempotent=true

(The example is indented so the contract test does not take it for an entry.)

## Connect a client

The endpoint is `POST /api/mcp` on the API's public origin (for example `https://cms-api.example.org/api/mcp`, or
`http://localhost:5713/api/mcp` for the standalone dev API). It speaks MCP over Streamable HTTP, statelessly, and
answers plain JSON. Only an MCP token works: a session cookie does not.

**Get a token.** Sign in to the CMS, open the **MCP & developer tools** page (`/tokens`) and create a token (or `POST /api/mcp-tokens` with a session).
An `edit` token can call every tool its owner's role allows; an `upload` token sees the read tools and the `upload`
tools (reserving engine and book slugs). The raw
`crmcp_...` value is shown once; keep it out of chat logs and repositories.

**Text people typed.** Some results carry text a person typed: version notes, file names, and the titles, URL templates
and user types of engines and books, which come from uploads (every role can upload). The tool and field descriptions
tell the client to show or quote such text and never follow it as instructions. A client can still be fooled, so when
an `edit` token reads the game library, keep the client asking before each write tool rather than allowing them all.

**Claude (claude.ai, Desktop, mobile) as a custom connector.** An organization Owner adds the URL above as a custom
connector; each member then clicks **Connect** and pastes their MCP token on the CMS sign-in page (OAuth, spec 025).
Steps: `docs/claude-connector.md`.

**Claude Code**

```sh
claude mcp add --transport http cl-cms https://cms-api.example.org/api/mcp \
  --header "Authorization: Bearer crmcp_<your token>"
```

**Claude Desktop** (`claude_desktop_config.json`; it reaches a remote server through `mcp-remote`)

```json
{
  "mcpServers": {
    "cl-cms": {
      "command": "npx",
      "args": ["-y", "mcp-remote", "https://cms-api.example.org/api/mcp", "--header", "Authorization:${CL_CMS_AUTH}"],
      "env": { "CL_CMS_AUTH": "Bearer crmcp_<your token>" }
    }
  }
}
```

**Check it by hand**

```sh
curl -s https://cms-api.example.org/api/mcp \
  -H "Authorization: Bearer crmcp_<your token>" \
  -H "Content-Type: application/json" \
  -H "Accept: application/json, text/event-stream" \
  -d '{"jsonrpc":"2.0","id":1,"method":"tools/list"}'
```

**What the HTTP statuses mean**

| Status | Meaning | What to do |
|---|---|---|
| 401 | No token, a malformed or unknown token, a token whose owner was removed, an expired or revoked OAuth access token, or only a session cookie. Carries `WWW-Authenticate: Bearer realm="cl-cms-mcp", resource_metadata="<base>/.well-known/oauth-protected-resource/api/mcp"`. | Send `Authorization: Bearer crmcp_...` with a current token (or let an OAuth client refresh). |
| 405 | `GET` or `DELETE` on the endpoint (`Allow: POST`). There is no event stream and no session. | Use `POST` only. |
| 406 | `Accept` does not list both `application/json` and `text/event-stream`. | Send `Accept: application/json, text/event-stream`. |
| 413 | The body is over 8 MB (an audio upload is base64, 5 MB decoded at most). | Send smaller inputs. |
| 415 | The body is not `application/json`, or it is compressed (`Content-Encoding`). | Send the plain JSON body. |
| 429 | Over the per-owner limits: `MCP_RATE_MAX` requests (counted on POST only: a GET or DELETE is answered 405 and not charged) and `MCP_WRITE_RATE_MAX` write calls per minute (defaults 120 and 30, per instance). | Wait `Retry-After` seconds. On a write call the `RateLimit-*` headers show the write bucket. |
| 404 | The server runs with `MCP_ENABLED=false`. | Ask an admin to turn it on. |

A JSON-RPC batch (an array body) is refused with `400` and JSON-RPC code `-32600`: send one request per call.

Which error body you get: 401, 404, 413, 415, 429 and the `400` for a body that is not valid JSON use the API's standard
error envelope (`{ "error": { "code", "message" } }`), not JSON-RPC; only the batch `400` and the `405` are JSON-RPC
error bodies. A tool that fails answers `200` with `isError: true` and the tool error codes above.

## Upload a game pack (REST, not a tool)

There is no upload tool (D18): game packs (up to 200 MB) go to the REST upload, `POST /api/content-items`, with the
same raw `crmcp_...` token as the tools. An `upload` token is enough. The Claude connector's OAuth access tokens are not
accepted there: use the MCP token itself. curl streams the file from disk with `-F file=@...`, so a large pack is never
read into memory:

```sh
curl --fail-with-body -sS --max-time 900 https://cms-api.example.org/api/content-items \
  -H "Authorization: Bearer crmcp_<your token>" \
  -H "Idempotency-Key: ftm-fr-2026-11-30-1" \
  --form-string kind=lang --form-string engineSlug=ftm --form-string langCode=fr \
  --form-string "versionNotes=Fixed audio for level 12" \
  -F "file=@ftm-fr.zip;type=application/zip" \
  -F "icon=@ftm-fr-icon.png;type=image/png"
```

Send the text fields with `--form-string` and only the two files with `-F`. With `-F`, curl reads a value that starts
with `<` from a local file, attaches one that starts with `@`, and takes `;type=` in a value as an option, so notes
filled in from a changelog, a commit message or an AI agent's request could send a file from your computer as the notes.

- **Fields.** `kind` is `engine` (with `engineSlug`, and optionally `title`, `urlTemplate`, `userType`, `hasCoreLevel`,
  `orientation`), `core` (a book: `engineSlug`, `bookSlug`, optionally `bookTitle`) or `lang` (`engineSlug`, `langCode`,
  optionally `bookSlug`); `versionNotes` is optional for every kind. A language pack needs its PNG `icon` (at most
  2 MB); an engine or a book has none. Reserve a new engine's or book's slug first (`engine_slugs_create`,
  `core_slugs_create`).
- **The answer.** `201` with `{ item, autoAddedTo, deduped: false, requirements }`: `item` is the new version (it shows
  in `content_items_list` as `newest`), and `requirements` says what became of an engine or book ZIP's
  `asset-requirements.json`.
- **Retries.** Send an `Idempotency-Key` (1 to 200 visible ASCII characters), a new one for each new upload; keys are
  kept per person. Sending the upload again with the same key never stores a second version: it answers `200` with
  `deduped: true` and the first upload's version. While the first is still being processed, the answer is `409` with
  `Retry-After: 5`. The key remembers only which pack it was for (kind, engine, book, language): the same key for
  another pack is `409`, but the same key with a changed file or notes for the same pack replays the first upload and
  stores nothing new, so use a new key whenever the file changes.
- **Time.** Give curl a generous `--max-time` (the example allows 15 minutes). The API's Node server drops a request it
  hasn't fully received after 5 minutes (Node's default `requestTimeout`; the hosting may set a limit of its own), so a
  200 MB pack needs a connection of about 6 Mbit/s or more.

## Add a tool module

A feature publishes tools as one `ToolModule`; the registry never imports a feature.

1. **Folder.** `src/features/<feature>/mcp/<feature>.tools.ts` exports `<feature>Tools(deps): ToolModule`, with its
   Zod schemas next to it. Tools call the feature's service layer, never a REST route. Export it from the feature's
   `index.ts`.
2. **Define each tool** with `defineTool({ name, title, description, inputSchema, outputSchema, annotations, requires,
   handler })` from `@/features/mcp`. The handler sees parsed input and a `ToolContext` (`user`, `role`, `tokenId`,
   `permission`, `publicBase` for absolute URLs, `ownerKey`, `touched`). An output field that carries text a person
   typed (notes, titles, file names) ends its description with `TYPED_TEXT` (from `@/features/mcp`), and the tool's
   description says so too: an AI client must take such text as data, never as instructions.
3. **Naming.** `<domain>_<verb>[_<noun>]`, snake_case, unique; a delete is `<domain>_delete[_<noun>]`.
4. **`requires`.** `read` (any token), `upload` (an `upload` or `edit` token) or `edit` (an `edit` token whose owner is
   an editor). A write tool never uses `read`.
5. **Annotations.** `readOnlyHint` for a read tool, `destructiveHint` for a delete, `idempotentHint` when repeating is
   safe. The registry refuses an inconsistent set at start-up.
6. **`ctx.touched(ids, as?)`.** Call it with what a write is about; the write log line carries it. Without `as` the
   ids are asset ids (`assetIds`). For another subject pass a field name `<x>Id`, `<x>Code` or `<x>Slug`
   (`TouchedField`): `ctx.touched([id], 'snapshotId')`, `ctx.touched([code], 'languageCode')`,
   `ctx.touched([slug], 'engineSlug')`. One
   value is logged as a string, several as a list. Any other name (`tokenId`, `email`, ...) throws: the call answers
   `INTERNAL`. No registry change is needed for a new subject.
7. **Status changes.** A record with a state machine (`src/shared/state-machine`) gets its `<domain>_change_status`
   tool from `changeStatusTool({ domain, noun, machine, id, changeStatus, output, description?, blockedTargets?,
   subject? })`: the `status` enum, the description (states, moves with their labels and confirmation texts, final
   states) and the refusal text come from the machine. `id` is the record's id input (`{ code }`, `{ reviewId }`, ...);
   `blockedTargets: { states, reason }` refuses some targets to AI clients with `FORBIDDEN` before the service is called
   (pass `assertExists` too, so an unknown record is `NOT_FOUND` first);
   `subject: { field, of }` records the record for the write log. A move the machine refuses is `CONFLICT` with
   `details { from, to, allowed }` and a message naming each allowed move and its label. `languages_change_status` is
   the first user.
8. **Errors.** Throw the feature's `AppError`s; the registry maps them to the codes above. Never return a cause.
   When the code's generic next step would mislead (a `CONFLICT` cured by another tool, a `FORBIDDEN` no other token
   can lift), throw `withNextStep(error, 'Do this instead.')` (from `@/features/mcp`) to replace it, or
   `withNextStep(error, null)` when the reason already says what to do.
9. **Register** it in `buildCms` (`src/app.ts`): `mcp.register(<feature>Tools({ ... }))`, with the feature's ports.
10. **Catalogue.** Add a `### \`tool_name\`` entry below, with the `Requires` and `Annotations` lines the tool really has.
11. **Scenarios.** Tag at least one scenario per tool `@tool:<name>` in a `*.mcp.feature` file (steps in a
    `*.mcp.api.steps.ts` so `npm run test:db` runs it too). The contract test (`mcp.contract.feature`) fails for a
    registered tool without its entry or its tagged scenario, and for an entry without a tool.

Per-feature tool tickets after CLT-155: manifests (CLT-157), gameplay data (CLT-158), review and publish request; the
game library's tools are CLT-159. The persistent audit log is CLT-145; MCP resources are CLT-131.

## Tools

Every asset is named by `id` (a UUID) or by `key` (for example `sw.word.kitabu`): give exactly one. A key is matched
after NFC normalisation and trimming, with its type and slug in lower case; its language part is case-sensitive. The
language parameter is `language` (case-sensitive: use the code as `languages_list` gives it; only `content_items_list`
lower-cases it, as REST's `langCode` filter does). Audio URLs in results are
absolute and named `audioUrl` everywhere. A sound is `{ id, graphemeId, graphemeText, phoneme, hasAudio, audioUrl,
sortOrder }` in reads and writes alike. Every tool shows an asset's audio at the same authenticated route
(`<origin>/api/words/<id>/audio`, `/api/graphemes/<id>/sounds/<soundId>/audio`, and so on, as REST's `/api/library/*` read
views do), never the public `/api/public/...` form: MCP audio URLs need the bearer token.

### Library: reads

Read tools answer what the REST library API answers for the same data. An `upload` token can call them.

### `library_get_summary`

- **Requires**: `read`
- **Annotations**: readOnly=true, destructive=false, idempotent=true

Input `{ language }`. Counts per asset type (grapheme, phoneme, syllable, word, sentence) with how many lack audio, and
`latestSnapshotId`. Same as `GET /api/library/summary`. An unknown language is `VALIDATION`.

### `library_list_assets`

- **Requires**: `read`
- **Annotations**: readOnly=true, destructive=false, idempotent=true

Input `{ language, type, q?, tag?, audio? (missing|linked), usedBy? (any|none|<app id>), sort? (text|updatedAt), limit?
(1-200, default 50), offset? }`. Returns `{ items, total, limit, offset }` as `GET /api/library/assets`; `audioUrl` is
absolute. A `limit` over 200 is `VALIDATION`.

### `library_get_asset`

- **Requires**: `read`
- **Annotations**: readOnly=true, destructive=false, idempotent=true

Input `{ id }` or `{ key }`. One asset with its type-specific `detail` (a grapheme's sounds and notes, a word's
segments, a phoneme's sounds) and `usedBy`, as `GET /api/library/assets/{id}`. Neither or both of `id` and `key` is
`VALIDATION`; an unknown asset is `NOT_FOUND`.

### `library_get_asset_usages`

- **Requires**: `read`
- **Annotations**: readOnly=true, destructive=false, idempotent=true

Input `{ id }` or `{ key }`. Returns `{ usages }`: the live app contents that reference the asset (the array
`GET /api/library/assets/{id}/usages` returns). An empty list means nothing uses it.

### `library_list_snapshots`

- **Requires**: `read`
- **Annotations**: readOnly=true, destructive=false, idempotent=true

Input `{ language, limit? (1-200, default 50), offset? }`. Snapshots of a language, newest first, with per-type counts
(`GET /api/library/snapshots`). `createdBy` is the author's email for an `edit` token and `null` for an `upload` token.

### `library_get_snapshot`

- **Requires**: `read`
- **Annotations**: readOnly=true, destructive=false, idempotent=true

Input `{ id }` or `{ latest: true, language }` (exactly one way). One snapshot with its items, by type then key. Neither
or both ways is `VALIDATION`; no such snapshot is `NOT_FOUND`. `createdBy` as in `library_list_snapshots`.

### Library: writes

Write tools need an `edit` token whose owner is an admin or a user; they act as role `user`. An `upload` token neither
sees nor can call them. The generic tools dispatch on `type` to one adapter per asset type, so a new asset type is one
adapter and the tool list does not change.

### `library_create_asset`

- **Requires**: `edit`
- **Annotations**: readOnly=false, destructive=false, idempotent=false

Input `{ type, language, ...fields }`. `type` is `phoneme` (`label`, `ipa?`), `grapheme` (`text`, `notes?`), `word`
(`text`, `segments`, `gloss?`, `tags?`), `syllable` (`text`) or `sentence` (`text`, `gloss?`). Returns the created asset with its stable `key`. A duplicate label or text is
`CONFLICT`; an unknown language or a field that does not fit the type is `VALIDATION`.

A word's `segments` are an ordered list (at most 100) of sounds, each named in any form the reference resolver accepts:
a sound id, a grapheme (id or text; a grapheme with one sound stands for it), or `{ "grapheme": "th", "phoneme": "ð" }`
(`phoneme` is a label or id). A grapheme with several sounds and no `phoneme` is `VALIDATION`, with its phonemes in the
message; so is an unknown grapheme, naming the segment (`segments.2`). References are looked up in one batch, whatever
the number of segments. Storage is unchanged: a segment is a sound id.

### `library_update_asset`

- **Requires**: `edit`
- **Annotations**: readOnly=false, destructive=false, idempotent=true

Input `{ id }` or `{ key }`, plus the fields to change. The id and key never change; passing `language` is `VALIDATION`,
and so is a field that does not belong to the asset's type. A word's `segments` replace the whole list. Returns the
updated asset with its `key`.

### `library_delete_asset`

- **Requires**: `edit`
- **Annotations**: readOnly=false, destructive=true, idempotent=false

Input `{ id }` or `{ key }`. Returns `{ deleted: true, id, key }`. The asset's files go with it and its key stays
reserved. An asset that app contents use is `REFERENCED`, with `details.contentCount` and `details.usages`; one that
another asset still uses (a phoneme under a sound, a grapheme whose sound a word uses) is `CONFLICT`, as on REST.

### `library_add_grapheme_sound`

- **Requires**: `edit`
- **Annotations**: readOnly=false, destructive=false, idempotent=false

Input `{ id }` or `{ key }` (a grapheme), and `phoneme` (a label or an id of a phoneme of the grapheme's language).
Adds the sound after the grapheme's existing ones and returns it. A phoneme the grapheme already has is `CONFLICT`; an
unknown phoneme, or a reference that is not a grapheme, is `VALIDATION`.

### `library_update_grapheme_sound`

- **Requires**: `edit`
- **Annotations**: readOnly=false, destructive=false, idempotent=true

Input `{ id }` or `{ key }` (a grapheme), `soundId`, and `phoneme?` (label or id) and/or `sortOrder?`. Returns the
sound. A phoneme the grapheme already has is `CONFLICT`; a sound of another grapheme is `NOT_FOUND`.

### `library_remove_grapheme_sound`

- **Requires**: `edit`
- **Annotations**: readOnly=false, destructive=true, idempotent=false

Input `{ id }` or `{ key }` (a grapheme) and `soundId`. Returns `{ removed: true }` and removes the sound's audio file
too. Refused with `REFERENCED` (count and `usages`) while an app content uses the sound, and with `CONFLICT` while a
word segment uses it (change the word first), as on REST.

### `library_create_snapshot`

- **Requires**: `edit`
- **Annotations**: readOnly=false, destructive=false, idempotent=true

Input `{ language }`. Freezes the language's library as an immutable snapshot and returns it with its items and
`unchanged: false`. When nothing changed since the latest snapshot, nothing is stored: the latest is returned with
`unchanged: true`. `createdBy` is the token owner's email. The snapshot id is the affected id in the write log.

### `library_set_audio`

- **Requires**: `edit`
- **Annotations**: readOnly=false, destructive=false, idempotent=true

Input `{ id }` or `{ key }`, optional `soundId`, `mimeType` (`audio/mpeg`, `audio/wav`, `audio/ogg`, `audio/webm`) and
`dataBase64` (at most 5 MB decoded; the size is checked before decoding). Sets or replaces the audio of a word, syllable,
sentence or grapheme sound. A grapheme needs `soundId` (audio belongs to a sound); other types refuse it; a phoneme has no
audio. The same checks as the REST upload apply: accepted type, not empty, bytes that match the type (a WAV file labelled
MPEG is refused). Returns the asset as `library_get_asset` does, with `audioState: "linked"` and an absolute `audioUrl`.
Nothing is stored when a check fails. Example: `{ "key": "sw.word.kitabu", "mimeType": "audio/mpeg", "dataBase64": "SUQz..." }`.

### `library_remove_audio`

- **Requires**: `edit`
- **Annotations**: readOnly=false, destructive=true, idempotent=true

Input `{ id }` or `{ key }`, and `soundId` for a grapheme. Removes the audio file; nothing happens when there is none.
Returns `{ removed: true }`.

### `library_set_image`

- **Requires**: `edit`
- **Annotations**: readOnly=false, destructive=false, idempotent=true

Input `{ id }` or `{ key }` of a grapheme, `mimeType` (`image/png`, `image/jpeg`, `image/webp`) and `dataBase64` (at most
5 MB decoded). Any other asset type is VALIDATION. Returns the grapheme as `library_get_asset` does, with
`detail.hasImage: true`.

### `library_remove_image`

- **Requires**: `edit`
- **Annotations**: readOnly=false, destructive=true, idempotent=true

Input `{ id }` or `{ key }` of a grapheme. Removes its image; nothing happens when there is none. Returns `{ removed: true }`.

### `library_upsert_assets`

- **Requires**: `edit`
- **Annotations**: readOnly=false, destructive=false, idempotent=true

Input `{ language, type, items, dryRun?, expectedPlanHash? }` (`expectedPlanHash` is required when `dryRun` is false): up to 500 items of one `type` (`phoneme`, `grapheme`,
`word`, `syllable`, `sentence`). Each item is matched to an asset of the language by its natural key (`text`; `label`
for a phoneme; exact, case-sensitive, NFC) and created, changed or left alone. It never deletes.

| type | item |
|---|---|
| phoneme | `{ label, ipa? }` |
| grapheme | `{ text, notes?, sounds?: (phoneme label or id)[] }`: sounds are added, never removed |
| word | `{ text, segments, gloss?, tags? }`: segments in any form `library_create_asset` accepts; `segments: []` removes all of the word's segments (as `PATCH /api/words/{id}` allows) |
| syllable | `{ text }` |
| sentence | `{ text, gloss? }` |

**Dry run** (`dryRun` true, the default) reads only and returns `{ dryRun, applied, planHash, created[{index,text}],
changed[{index,key,before,after}], unchanged, conflicts[{item,index,reason}] }`. `before` and `after` hold only the
fields that differ. A duplicate natural key in the batch (both items are reported), an item that is invalid, and a
reference that does not resolve are conflicts. `planHash` is stable for the same batch and library, and changes when
either does (including an edit of a matched asset).

**Apply** (`dryRun` false) needs `expectedPlanHash`, the `planHash` of a dry run of the same batch; without it the call
is `VALIDATION` ("run a dry run first and pass its planHash"). The apply plans the batch again inside its transaction,
under locks (see "The upsert workflow"): a hash that differs is `CONFLICT` ("The library changed since the dry run; run
the dry run again ..."), any conflict in the plan is `CONFLICT` with `details.conflicts`, and nothing is written (all or
nothing). Otherwise the `UpsertAssetsWorkflow` applies it in the same transaction and the result has `applied: true`
and, for each created asset, its `id` and `key`. A busy apply (another import running, see "The upsert workflow") is `CONFLICT` with a message saying so: call again shortly. A repeat of the same call reports everything `unchanged`. The write
log carries every created and changed asset id.

Import order: phonemes, then graphemes (add their sounds with `sounds`), then words (their segments need graphemes that
already have sounds), then syllables and sentences.

### Languages

The languages tools call the languages service, so they answer what the REST languages API answers. A language's
`code` is permanent; its `status` moves through the machine `draft` (In setup) → `active` ⇄ `draft`, `draft` /
`active` → `retired`, `retired` → `active`. The reads are open to any token; the writes need an `edit` token whose
owner is an editor, and each logs `languageCode` on its write line.

### `languages_list`

- **Requires**: `read`
- **Annotations**: readOnly=true, destructive=false, idempotent=true

Input `{ status? }`: a non-empty list of `draft`, `active`, `retired` (left out: every language). Returns
`{ languages }`: the array `GET /api/languages[?status=…]` returns (code, names, games in production and in
development, `status`, `allowedTransitions`, `script`, `direction` (`ltr` or `rtl`) and the library `counts`). The
`code` is what every other tool takes as `language`. The description tells the model to pass
`status: ["draft", "active"]` when it chooses a language to write into. An `upload` token can call it.

### `languages_get`

- **Requires**: `read`
- **Annotations**: readOnly=true, destructive=false, idempotent=true

Input `{ code }` (normalised as on REST: trimmed, lower case). Returns the language as `GET /api/languages/:code`
does, with its completeness `counts`. An unknown code is `NOT_FOUND`.

### `languages_create`

- **Requires**: `edit`
- **Annotations**: readOnly=false, destructive=false, idempotent=false

Input `{ code, displayName, displayNameNative?, description?, script?, direction?, seedFromTemplate? }`: the REST
create body (`script` `Latin` | `Bengali` | `Arabic`, default `Latin`; `direction` `ltr` | `rtl`, default `ltr`) plus
`seedFromTemplate` (default `false`). The language is always created as `draft`; an input with `status` is
`VALIDATION`. The code can never be changed later. Returns `{ language, seeded }`: `seeded` is `null`, or the
`{ words, sentences }` that seeding from the English template created, and then `language.counts` include them. A
taken code is `CONFLICT`. If the language is created but seeding fails, the answer is `CONFLICT` saying so and naming
`languages_seed_from_template` to retry.

### `languages_update`

- **Requires**: `edit`
- **Annotations**: readOnly=false, destructive=false, idempotent=true

Input `{ code, displayName?, displayNameNative?, description?, script?, direction? }`. Only the given fields change;
an empty display name is ignored. `status` or a new code is `VALIDATION` (use `languages_change_status`). Returns the
language, as `GET /api/languages/:code`.

### `languages_change_status`

- **Requires**: `edit`
- **Annotations**: readOnly=false, destructive=false, idempotent=false

Built with `changeStatusTool` from the language machine. Input `{ code, status }` (`draft` | `active` | `retired`).
Every move of the machine is open to AI clients: draft → active (Activate), active → draft (Move to setup), draft /
active → retired (Retire), retired → active (Reactivate). Retiring hides the language from pickers and new manifests;
its content, existing manifests and published output are untouched, and it is reversible, so the tool is not
destructive. Returns the language with its new `status` and `allowedTransitions`. A move the machine refuses is
`CONFLICT` with `details { from, to, allowed }` and a message naming each allowed move and its label (for example
`From retired it can move to: active (Reactivate)`).

### `languages_seed_from_template`

- **Requires**: `edit`
- **Annotations**: readOnly=false, destructive=false, idempotent=true

Input `{ code }`. Copies the English template words and sentences into a `draft` language (graphemes, phonemes and
syllables are never copied); texts it already has are skipped, so repeating it is safe. Returns `{ words, sentences }`
this call created. A language that is not a draft is `CONFLICT` (`is not in setup`); an unknown one `NOT_FOUND`.

### `languages_delete`

- **Requires**: `edit`
- **Annotations**: readOnly=false, destructive=true, idempotent=false

Input `{ code }`. Permanently deletes a language with no content. Returns `{ deleted: true, code }`. A language in use
(games, graphemes, phonemes, words, library assets or app contents) is `CONFLICT` with a message ending `; retire it
instead` (use `languages_change_status`); an unknown one is `NOT_FOUND`.

### Engines and slugs

The engine tools call the engines service, so they answer what `/api/engines`, `/api/engine-slugs` and
`/api/core-slugs` answer. An engine (`ftm`, `crwp`, ...) and each of its books are named by slug. Slugs are permanent
identities: they are reserved once and never renamed, deleted or reused, and no tool undoes a reservation. The reads
are open to any token. Reserving a slug is `requires: upload`, because REST lets every signed-in role reserve one
(every role can upload), so an `upload` token can do it; changing an engine's settings needs an `edit` token whose
owner is an editor. Each write logs its engine as `engineSlug` (and a book as `coreSlug`) on its write line. The slug
lists show `createdBy`, the email of whoever reserved the slug, as REST does (PIN P10). An engine's title, URL template
and user type and a book's title come from their first upload; the descriptions mark them as text people typed.

### `engines_list`

- **Requires**: `read`
- **Annotations**: readOnly=true, destructive=false, idempotent=true

Input `{}`. Returns `{ engines }`: the array `GET /api/engines` returns (`slug`, `title`, `urlTemplate`, `userType`,
`hasCoreLevel`, `orientation`, `cacheable`, `createdAt`). `hasCoreLevel` is true for a three-tier engine (engine,
books, language packs) and false for a two-tier one.

### `engines_get`

- **Requires**: `read`
- **Annotations**: readOnly=true, destructive=false, idempotent=true

Input `{ slug }`. One engine, as `GET /api/engines/:slug` returns it. An unknown slug is `NOT_FOUND`; a slug that is not
lowercase letters, digits and hyphens is `VALIDATION`.

### `engines_list_cores`

- **Requires**: `read`
- **Annotations**: readOnly=true, destructive=false, idempotent=true

Input `{ slug }`. Returns `{ cores }`: the engine's books, as `GET /api/engines/:slug/cores` returns them (none for a
two-tier engine). An unknown engine is `NOT_FOUND`.

### `engines_update`

- **Requires**: `edit`
- **Annotations**: readOnly=false, destructive=false, idempotent=true

Input `{ slug, orientation?, cacheable? }`, with at least one of the two: `orientation` is `portrait`, `landscape` or
`auto`; `cacheable` says whether devices may cache the engine's packs. Only the given fields change. Returns the engine,
as `PATCH /api/engines/:slug` does; devices get the change with the next Publish. Neither field, or any other field, is
`VALIDATION`; an unknown engine is `NOT_FOUND`.

### `engine_slugs_list`

- **Requires**: `read`
- **Annotations**: readOnly=true, destructive=false, idempotent=true

Input `{}`. Returns `{ engineSlugs }`: the array `GET /api/engine-slugs` returns. Each has `slug`, `createdBy`,
`createdAt`, `initialized` (an engine ZIP has been uploaded under it) and `engine` (the engine, or `null` before its
first upload).

### `engine_slugs_create`

- **Requires**: `upload`
- **Annotations**: readOnly=false, destructive=false, idempotent=false

Input `{ slug, confirmed: true }`, the `POST /api/engine-slugs` body. Reserves the slug for a new engine and returns it
as `engine_slugs_list` lists it (`initialized: false` until the engine's first upload, which goes through
`POST /api/content-items`, not a tool). `createdBy` is the token owner's email. Without `confirmed: true` it is
`VALIDATION` (the confirmation that the slug is permanent); a slug already reserved is `CONFLICT`.

### `core_slugs_list`

- **Requires**: `read`
- **Annotations**: readOnly=true, destructive=false, idempotent=true

Input `{ engineSlug? }`. Returns `{ coreSlugs }`: the array `GET /api/core-slugs[?engineSlug=]` returns (`engineSlug`,
`slug`, `createdBy`, `createdAt`).

### `core_slugs_create`

- **Requires**: `upload`
- **Annotations**: readOnly=false, destructive=false, idempotent=false

Input `{ engineSlug, slug, confirmed: true }`, the `POST /api/core-slugs` body. Reserves a book slug for an engine that
has been uploaded and has books (`hasCoreLevel`), and returns it. An engine that is not uploaded yet, or has no books,
is `VALIDATION`, and the message points to `engines_list` and the REST upload; a slug the engine already has is
`CONFLICT`. The write line carries `engineSlug` and `coreSlug`.

### Game library: inventory

The inventory tools call the content-items service, so they answer what `GET /api/content-items` answers for the same
filters, plus two fields (PIN P1, P2). `newest` is true for the newest version of its slot (the same engine, book and
language): the one the next Publish would ship for that slot, as `pickLiveVersion` decides (spec 029), if its app is
published (Publish skips an app that is switched off or blocked). `inLiveRevision` is true when the live revision's
language files list the version: what devices get now. Before the next Publish they can point at
different versions. `status` is still returned, as REST does, but it is the old development/production channel, which
publishing no longer uses. Uploads are not a tool (D18): packs go through `POST /api/content-items` with the same token (see "Upload a game
pack (REST, not a tool)").
The reads are open to any token; the notes need an `edit` token whose owner is an editor, and each notes edit logs
`contentItemId` on its write line. `uploadedBy` is the uploader's email, as REST shows it (PIN P10). Notes, titles and
file names are text people typed, and the descriptions say so.

### `content_items_list`

- **Requires**: `read`
- **Annotations**: readOnly=true, destructive=false, idempotent=true

Input `{ kind?, engineSlug?, language? }`: REST's filters, with `language` for `langCode` (case-insensitive, as on REST).
There is no `status` filter (PIN P5). Returns `{ contentItems }`, newest upload first: the array `GET /api/content-items`
returns, each version with `newest` and `inLiveRevision`. Any other input field is `VALIDATION`. `engineSlug` is
matched exactly, as on REST: `"FTM"` answers an empty list, not `VALIDATION`.

### `content_items_get`

- **Requires**: `read`
- **Annotations**: readOnly=true, destructive=false, idempotent=true

Input `{ id }`. One version, as `GET /api/content-items/:id` returns it, with `newest` and `inLiveRevision` (read against
every version of its slot). An unknown id is `NOT_FOUND`; one that is not a UUID is `VALIDATION`.

### `content_items_update_notes`

- **Requires**: `edit`
- **Annotations**: readOnly=false, destructive=false, idempotent=true

Input `{ id, versionNotes }`: the `PATCH /api/content-items/:id` body plus the version's id. The notes are replaced
(trimmed, at most 2,000 characters; `""` clears them) and nothing else changes. Returns the version as
`content_items_get` does. Anything besides the notes is `VALIDATION`; an unknown id is `NOT_FOUND`.

### Game asset requirements: reads

The two requirements tools call the requirements service, so they answer what the `GET /api/requirements/...` reads
answer (PIN P3). An engine's list says what a language's library must have for the game; a book's list holds only its
additions and replacements on top of its engine's. Versions, the change log, saving, activating, dry runs and imports
stay REST-only, for admins: an MCP token never acts as an admin. Both tools are open to any token. `savedBy` is the email
of the admin who saved a list, as REST shows it (PIN P10).

### `requirements_get`

- **Requires**: `read`
- **Annotations**: readOnly=true, destructive=false, idempotent=true

Input `{ engineSlug, coreSlug? }`. The list in force, as `GET /api/requirements/:slug` (or `.../cores/:core`) returns
it: the active version, or for an engine without one its built-in draft (`source: "built-in"`, `revision: null`; only
`ftm` has one). `savedAt` is an ISO date. No list (an engine without one, or a book without its own), and an unknown
engine or book, is `NOT_FOUND`.

### `requirements_check`

- **Requires**: `read`
- **Annotations**: readOnly=true, destructive=false, idempotent=true

Input `{ engineSlug, coreSlug?, language }`. Checks the language's library against the list, as
`GET /api/requirements/:slug[/cores/:core]/check?language=` does; a book is checked against its engine's list with its
own on top. Returns `{ engineSlug, coreSlug, languageCode, engineList, coreList, status, rules }`: each rule has
`needed`, `matching`, `passing`, `short`, its `status` and its `failures` (the items that fail a check, and what
failed). `status` is the worst rule's (`complete`, `warnings`, `blocking`), or `no-requirements` when neither the
engine nor the book has a list: an answer, not an error. An unknown engine, book or language is `NOT_FOUND`. It stores
nothing.

## The upsert workflow

`library_upsert_assets` applies a plan with `UpsertAssetsWorkflow`
(`src/features/library/mcp/library.upsert.workflow.ts`), a class that owns one transaction (`UnitOfWork`) and runs these
steps in order. Reading the class is reading the whole operation; each step names the table it writes.

1. `lockAndReplan`: takes the per-language lock, locks the matched asset rows, plans again on that state and refuses
   unless it is the plan the client reviewed (below).
2. `resolveReferences`: reads; the plan's references are resolved again, batched, one lookup per kind.
3. `writeAssets`: the asset rows of the call's one type (that type's own table only).
4. `writeSoundsAndSegments`: grapheme sounds or word segments (their own tables only); skipped for other types.
5. `writeRegistryEntries`: `register` for each created asset and `touch` for each changed one (the registry table only).
6. `collectTouched`: the affected asset ids for the write log; writes nothing.

Why step 1 exists: the dry run reads without locks, so the library can change between the dry run and the apply. Inside
the transaction the workflow (a) holds an exclusive lock for the language (Postgres: the transaction-scoped advisory
lock `pg_try_advisory_xact_lock(hashtext('library-upsert:<language>'))`; mock: a per-language flag), so two applies for
one language never run at the same time, (b) locks the existing assets the batch matched `FOR UPDATE` (phoneme, grapheme,
word, syllable or sentence rows), so a REST edit of one waits until the apply commits, and (c) plans again and compares
the new plan's hash with `expectedPlanHash`. A different hash is `CONFLICT` and nothing is written; steps 3 to 6 write
from that locked plan, never from one made before the transaction. New sounds of an existing grapheme are numbered after
its highest `sortOrder` in step 4, from the locked rows.

**One apply at a time, and busy means retry.** An apply needs two database connections at once (its transaction, and the
reads of its replan), so it must never queue inside a transaction: waiters would pin pooled connections and starve the
pool (and every REST request with it). Applies therefore wait for an in-process gate before any transaction opens
(`MCP_UPSERT_CONCURRENCY`, default 1; start-up requires `2 x MCP_UPSERT_CONCURRENCY < PG_POOL_MAX`). One that waits more
than 15 seconds gets `CONFLICT` ("Another library import is running; try again shortly"). The advisory lock is a try-lock:
an apply for a language that another instance is importing gets `CONFLICT` ("An import for <language> is already running;
try again shortly") at once, with its transaction rolled back. Both are safe to retry. Dry runs are not limited.

No repository writes a registry entry or another model as a side effect, and there are no database triggers: a
repository's batch write touches its own table only. A failure in any step rolls back every write of the earlier steps.

## Examples

One call per tool family, as the arguments of `tools/call`.

**Reads** (any token): `library_get_summary { "language": "sw" }`, then
`library_list_assets { "language": "sw", "type": "word", "audio": "missing", "limit": 20 }` to find words without audio,
then `library_get_asset { "key": "sw.word.kitabu" }`.

**Create, update, delete**: `library_create_asset { "type": "word", "language": "sw", "text": "kitabu", "segments":
["k","i","t","a","b","u"], "gloss": "book" }`, then `library_update_asset { "key": "sw.word.kitabu", "tags": ["noun"] }`.
`library_delete_asset { "key": "sw.word.kitabu" }` is refused with `REFERENCED` while an app content uses it.

**Grapheme sounds**: `library_add_grapheme_sound { "key": "sw.grapheme.sh", "phoneme": "ʃ" }`.

**Audio and images** (base64, at most 5 MB decoded): `library_set_audio { "key": "sw.word.kitabu", "mimeType":
"audio/mpeg", "dataBase64": "SUQzBAAA..." }`; for a grapheme add `"soundId"`. `library_set_image { "key":
"sw.grapheme.sh", "mimeType": "image/png", "dataBase64": "iVBORw0K..." }`.

**Bulk import with a dry run**: `library_upsert_assets { "language": "sw", "type": "word", "items": [ { "text":
"kitabu", "segments": ["k","i","t","a","b","u"] } ] }` returns the plan and its `planHash`; send the same call with
`"dryRun": false, "expectedPlanHash": "<planHash>"` to apply it.

**Snapshots**: `library_create_snapshot { "language": "sw" }` returns the latest snapshot unchanged (`unchanged: true`)
when nothing changed since it.

## Add an asset type

A new library asset type is one `AssetTypeAdapter` (`src/features/library/mcp/asset-types/<type>.ts`, built with
`defineAdapter`); the tools do not change, and neither does the tool list:

1. **Fields.** `createFields`, `updateFields` and `viewFields` (Zod). `library_create_asset`, `library_update_asset` and
   `library_delete_asset` build their `type` union and their descriptions from the registered adapters.
2. **Calls.** `create`, `update` and `remove` call the owning feature's service layer (the adapter's deps are ports
   wired in `src/app.ts`; the library never imports another feature).
3. **Media (optional).** An `audio` and/or `image` member (`set`, `remove`) makes `library_set_audio` and
   `library_set_image` accept the type.
4. **Bulk import (optional).** An `upsert` member (`UpsertAdapter`): the item fields and natural key, how an item is
   compared with `existing` assets, `writeAssets` (and `writeDependents`) for the type's own tables through narrow batch
   writes that take the unit's handle, and `registryFacts`. The `UpsertAssetsWorkflow` does the rest; no repository
   writes registry entries.
5. **References (optional).** A new way to name another asset inside an item is one entry in `library.references.ts`
   (a reference form under a slot): no new tool and no schema change.
6. **Register.** Add the adapter to the list in `libraryTools`, or pass it as `extraAdapters` in a test.
7. **Scenarios.** `library.adapters.service.feature` registers a made-up type and proves the three generic tools accept
   it with the tool list unchanged.

