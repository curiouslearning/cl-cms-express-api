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
  engine as `engineSlug`, a schema app as `appId` and its document as `contentId`, a language app as `appKey`) and whether it succeeded. Inputs, emails and tokens are never logged. This is the operational log, not an audit trail.

## Error codes

A failing call answers `{ isError: true, code, message, details? }`; the message ends with a sentence on what to do next.

| Code | Meaning |
|---|---|
| `VALIDATION` | The input is wrong; `details` lists each Zod issue with its path. Text holding U+0000 (NUL) anywhere in the input is refused before the schema check, `details` naming each place, and the tool does not run (Git Issue #149). |
| `NOT_FOUND` | No such tool, asset, app or document, or nothing at a JSON pointer. |
| `CONFLICT` | The state does not allow it (a duplicate, a changed library, a plan with conflicts). |
| `REFERENCED` | The asset is still used; `details` has `contentCount` and `usages` (at most 50, `truncated: true` when there are more; left out when they cannot be read). |
| `FORBIDDEN` | The token may not call this tool. A hidden tool and a missing one answer alike. |
| `INTERNAL` | An unexpected failure; the cause is logged, never returned. |

## Permission matrix

| `Requires` | `upload` token | `edit` token of an admin | `edit` token of a user | `edit` token of a contributor |
|---|---|---|---|---|
| `read` | yes | yes | yes | yes |
| `upload` | yes | yes | yes | yes |
| `edit` | no | yes | yes | no |
| `admin` | no | yes | no | no |

The owner's role is read on every call, so a demoted owner loses the edit tools (or the admin tools) at once, and a
removed owner's token authenticates to nothing. `admin` tools (Git Issue #113) are REST's admin-only writes: they read
the owner's own role, while every other tool, and REST, see an `edit` token as at most a `user`. Tools a token may not
call are hidden from `tools/list` and answer `FORBIDDEN`; a name no tool has answers `FORBIDDEN` too, except to an
admin's `edit` token (`NOT_FOUND`), so nobody else can tell a hidden tool from a missing one.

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
and user types of engines and books, which come from uploads (editors, admins and any token can upload; a contributor signed in to the CMS cannot, Git Issue #83), and gameplay data documents and
their names, which editors write. The tool and field descriptions tell the client to show or quote such text and never
follow it as instructions. A client can still be fooled, so when an `edit` token reads the game library or gameplay
data, keep the client asking before each write tool rather than allowing them all. A gameplay data write is a pending
draft (Git Issue #120): games are not served it until a person signed in to the CMS accepts it, so a write the client
was fooled into is caught there; still read each `app_contents_` write's `path` and `value` (or `data`).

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
   handler })` from `@/features/mcp`. The handler sees parsed input and a `ToolContext` (`user`, `role` (capped), `ownerRole`, `tokenId`,
   `permission`, `publicBase` for absolute URLs, `ownerKey`, `touched`). An output field that carries text a person
   typed (notes, titles, file names) ends its description with `TYPED_TEXT` (from `@/features/mcp`), and the tool's
   description says so too: an AI client must take such text as data, never as instructions.
3. **Naming.** `<domain>_<verb>[_<noun>]`, snake_case, unique; a delete is `<domain>_delete[_<noun>]`.
4. **`requires`.** `read` (any token), `upload` (an `upload` or `edit` token), `edit` (an `edit` token whose owner is
   an editor) or `admin` (an `edit` token whose owner is an admin: for what REST keeps to admins). A write tool never
   uses `read`.
5. **Annotations.** `readOnlyHint` for a read tool, `destructiveHint` for a delete, `idempotentHint` when repeating is
   safe. The registry refuses an inconsistent set at start-up.
6. **`ctx.touched(ids, as?)`.** Call it with what a write is about; the write log line carries it. Without `as` the
   ids are asset ids (`assetIds`). For another subject pass a field name `<x>Id`, `<x>Code`, `<x>Slug` or `<x>Key`
   (`TouchedField`): `ctx.touched([id], 'snapshotId')`, `ctx.touched([code], 'languageCode')`,
   `ctx.touched([slug], 'engineSlug')`, `ctx.touched([key], 'appKey')`. One
   value is logged as a string, several as a list. Any other name (`tokenId`, `ownerKey`, `email`, ...) throws: the call answers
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

Per-feature tool tickets after CLT-155: manifests (CLT-157), review and publish request; the game library's tools are
CLT-159, the gameplay data tools CLT-158. The persistent audit log is CLT-145. CLT-131 serves the game developer spec as
the read tool `developer_spec_get` (below); MCP resources are not built yet (a resource for the spec is a follow-up).

## Tools

There are 76 tools, in the groups below. An `upload` token, or an `edit` token whose owner is a contributor, can call
35 of them (33 `read`, 2 `upload`); an `edit` token of a user adds the 31 `edit` tools (66); an admin's `edit` token
adds the 10 `admin` tools (all 76). There are 73 tools while `REVIEWERS_ENABLED` is off, the default: the three review
assignment tools (one `edit`, two `read`) are then neither listed nor callable, so the numbers are 33, 63 and 73. How
a game reaches learners since #121: an upload stores a version; a language's **language manifest** pins one version of
each part of each of its games; the next Publish, which a person starts in the CMS, ships what the language manifests
pin. So an upload ships only once a pin moves to it (see "Manifests").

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

Input `{ language }`. Counts per asset type (grapheme, phoneme, syllable, word, sentence, ui_text) with how many lack
audio (never a UI text: its recording is optional), and
`latestSnapshotId`. Same as `GET /api/library/summary`. An unknown language is `VALIDATION`.

### `library_list_assets`

- **Requires**: `read`
- **Annotations**: readOnly=true, destructive=false, idempotent=true

Input `{ language, type, q?, tag?, audio? (missing|linked), mediaDrafts? (pending|none),
review? (notReviewed|aiChecked|nativeReviewed|problemFound|changed: its content changed since its review), usedBy? (any|none|<app id>), sort? (text|updatedAt), limit? (1-200, default 50), offset? }`. Returns `{ items, total, limit, offset }` as
`GET /api/library/assets`; `audioUrl` is absolute, and each item's `pendingMediaDrafts` counts the pictures and
recordings waiting for a person's review (Git Issue #83) and `review` is its review state (Git Issue #40). A `limit` over 200 is `VALIDATION`.

### `library_get_asset`

- **Requires**: `read`
- **Annotations**: readOnly=true, destructive=false, idempotent=true

Input `{ id }` or `{ key }`. One asset with its type-specific `detail` (a grapheme's sounds and notes, a word's
segments, a phoneme's sounds), `usedBy` and `mediaDrafts` (the pending pictures and recordings a token wrote, newest
first: Git Issue #83), as `GET /api/library/assets/{id}`. Neither or both of `id` and `key` is `VALIDATION`; an unknown
asset is `NOT_FOUND`.

### `library_get_asset_usages`

- **Requires**: `read`
- **Annotations**: readOnly=true, destructive=false, idempotent=true

Input `{ id }` or `{ key }`. Returns `{ usages }`: the live app contents that reference the asset (the array
`GET /api/library/assets/{id}/usages` returns). An empty list means nothing uses it. Documents reference letters,
sounds, words, syllables and sentences (the last two since Git Issue #114); a UI text is never referenced.

### `library_list_ui_text_to_translate`

- **Requires**: `read`
- **Annotations**: readOnly=true, destructive=false, idempotent=true

Input `{ language, states? }` (`states`: any of `missing`, `draft`, `outOfDate`; default `missing` and `outOfDate`).
What a language still needs of the parent app's interface text (Git Issue #43): `{ language, sourceLanguage, total,
counts { missing, draft, outOfDate, approved }, items, rules }`. Each item is `{ uiKey, state, english, text,
writtenFor, note? }` in the English file's order: `english` is the English now, `text` the translation as it is and
`writtenFor` the English it was written for (both null when missing). `note` is set when the app splits the string
at its commas (`parent.dayInitials`: keep seven parts). `rules` says how to write a translation: keep the
`{placeholders}` and the spaces at the ends, plain words (the parent app's UISPEC S8.8), and everything written is a
draft. English (`en`) and an unknown language are `VALIDATION`.

### `library_list_snapshots`

- **Requires**: `read`
- **Annotations**: readOnly=true, destructive=false, idempotent=true

Input `{ language, limit? (1-200, default 50), offset? }`. Snapshots of a language, newest first, with per-type counts
(`GET /api/library/snapshots`). `createdBy` is the author's email for an `edit` token whose owner has an editor role (as
on REST) and `null` for an `upload` token or an `edit` token owned by a contributor.

### `library_get_snapshot`

- **Requires**: `read`
- **Annotations**: readOnly=true, destructive=false, idempotent=true

Input `{ id }` or `{ latest: true, language }` (exactly one way). One snapshot with its items, by type then key. Neither
or both ways is `VALIDATION`; no such snapshot is `NOT_FOUND`. `createdBy` as in `library_list_snapshots`.

### `library_list_reviews`

- **Requires**: `read`
- **Annotations**: readOnly=true, destructive=false, idempotent=true

Input `{ id | key, limit? (1-200, default 50), offset? }`. Returns `{ id, review, contentMarker, recordings, reviews, total, limit, offset }` (Git Issue #40): the asset's own state
`{ state, reviewedAt, changedSince }` (null for a ui_text, which has its own approval), each recording version with its
state (`{ id, soundId, version, current, note, review }`), and a page of the history of both, newest first
(`GET /api/library/assets/:id/reviews`). `changedSince` is true when the text, gloss, picture, sounds, segments or derived
pronunciation changed after the state was set, of the asset or of the recording; tags, notes and recordings do not count. `contentMarker` is opaque and names the content as it is now. A marker
vouches only for content read with it or after it: send `library_add_review` the one of the `library_get_asset` answer you
checked, or this one when you read it before the content. States: `notReviewed`, `aiChecked`, `nativeReviewed`, `problemFound`.
`createdBy` is null unless the token's level is `edit` and its owner an editor. The states are information only: no app is
served anything else because of them. A deleted asset is `NOT_FOUND`, as in `library_get_asset`; its history is kept, and
the REST route answers it by id.

### Library: writes

Write tools need an `edit` token whose owner is an admin or a user; they act as role `user`. An `upload` token neither
sees nor can call them. The generic tools dispatch on `type` to one adapter per asset type, so a new asset type is one
adapter and the tool list does not change.

### `library_create_asset`

- **Requires**: `edit`
- **Annotations**: readOnly=false, destructive=false, idempotent=false

Input `{ type, language, ...fields }`. `type` is `phoneme` (`label`, `ipa?`), `grapheme` (`text`, `notes?`), `word`
(`text`, `segments`, `gloss?`, `tags?`), `syllable` (`text`), `sentence` (`text`, `gloss?`) or `ui_text` (`uiKey`, `text`). Returns the created asset with its stable `key`. A duplicate label or text is
`CONFLICT`; an unknown language or a field that does not fit the type is `VALIDATION`.

A word's `segments` are an ordered list (at most 100) of sounds, each named in any form the reference resolver accepts:
a sound id, a grapheme (id or text; a grapheme with one sound stands for it), or `{ "grapheme": "th", "phoneme": "ð" }`
(`phoneme` is a label or id). A grapheme with several sounds and no `phoneme` is `VALIDATION`, with its phonemes in the
message; so is an unknown grapheme, naming the segment (`segments.2`). References are looked up in one batch, whatever
the number of segments. Storage is unchanged: a segment is a sound id.

A `ui_text` goes through the UI text service, so the page's rules hold: a translation needs the English string of its
`uiKey` and keeps its `{placeholders}` (`VALIDATION` otherwise), it is a draft, and rewording an approved one with
`library_update_asset` makes it a draft again. No tool approves: a person does, signed in to the CMS. Its key is
`<language>.ui_text.<uiKey with dots as dashes, lower case>`, cut to 60 characters (a key already used gets `-2`).
Recordings go through `library_set_audio`.

### `library_update_asset`

- **Requires**: `edit`
- **Annotations**: readOnly=false, destructive=false, idempotent=true

Input `{ id }` or `{ key }`, plus the fields to change. The id and key never change; passing `language` is `VALIDATION`,
and so is a field that does not belong to the asset's type. A word's `segments` replace the whole list. Returns the
updated asset with its `key`.

### `library_delete_asset`

- **Requires**: `edit`
- **Annotations**: readOnly=false, destructive=true, idempotent=false

Input `{ id }` or `{ key }`. Returns `{ deleted: true, id, key }`. A grapheme's image goes with it, recordings
are kept (Git Issue #39) and its key stays reserved. An asset that app contents use is `REFERENCED`, with `details.contentCount` and `details.usages`; one that
another asset still uses (a phoneme under a sound, a grapheme whose sound a word uses) is `CONFLICT`, as on REST. An
asset holding a file the apps are served (a grapheme's image or a sound's recording, a word's, syllable's or sentence's
recording) is `FORBIDDEN` (Git Issue #83): a person signed in to the CMS deletes it. Its pending media drafts go with it.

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

Input `{ id }` or `{ key }` (a grapheme) and `soundId`. Returns `{ removed: true }`; its recordings are kept
(Git Issue #39). Refused with `REFERENCED` (count and `usages`) while an app content uses the sound, and with `CONFLICT` while a
word segment uses it (change the word first), as on REST. A sound with a recording the apps are served is `FORBIDDEN`
(Git Issue #83).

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
`dataBase64` (at most 5 MB decoded; the size is checked before decoding), optional `note` (what to say about the
recording, at most 500 characters; its reviewer sees it). Sets or replaces the audio of a word, syllable,
sentence or grapheme sound. A grapheme needs `soundId` (audio belongs to a sound); other types refuse it; a phoneme has no
audio. The same checks as the REST upload apply: accepted type, not empty, bytes that match the type (a WAV file labelled
MPEG is refused). The file is a **media draft** (Git Issue #83): the apps are not served it until a person signed in to
the CMS accepts it (`POST /api/library/media-drafts/{draftId}/accept`, session only) or discards it; a newer draft of
the same audio replaces it. An accepted recording is the next numbered version, in the name of the token's owner, and
the one served before is kept (Git Issue #39). No tool accepts or discards a draft. Returns the asset as `library_get_asset` does: its
`mediaDrafts` lists the pending draft, while `audioState` and `audioUrl` still show what the apps are served. Nothing is
stored when a check fails. Example: `{ "key": "sw.word.kitabu", "mimeType": "audio/mpeg", "dataBase64": "SUQz..." }`.

### `library_remove_audio`

- **Requires**: `edit`
- **Annotations**: readOnly=false, destructive=true, idempotent=true

Input `{ id }` or `{ key }`, and `soundId` for a grapheme. Nothing happens when there is no audio; returns
`{ removed: true }`. Audio the apps are served is removed only by a person signed in to the CMS: the tool is `FORBIDDEN`
then (Git Issue #83).

### `library_set_image`

- **Requires**: `edit`
- **Annotations**: readOnly=false, destructive=false, idempotent=true

Input `{ id }` or `{ key }` of a grapheme, `mimeType` (`image/png`, `image/jpeg`, `image/webp`) and `dataBase64` (at most
5 MB decoded). Any other asset type is VALIDATION. The same checks as the REST upload apply: accepted type, not empty,
bytes that match the type (a text file labelled PNG is refused, Git Issue #149). Returns the grapheme as
`library_get_asset` does. The image is a media draft, as `library_set_audio`'s file (Git Issue #83): `detail.hasImage`
is unchanged and `mediaDrafts` lists it until a person accepts it. Nothing is stored when a check fails.

### `library_remove_image`

- **Requires**: `edit`
- **Annotations**: readOnly=false, destructive=true, idempotent=true

Input `{ id }` or `{ key }` of a grapheme. Nothing happens when there is no image; returns `{ removed: true }`. An image
the apps are served is removed only by a person signed in to the CMS: the tool is `FORBIDDEN` then (Git Issue #83).

### `library_add_review`

- **Requires**: `edit`
- **Annotations**: readOnly=false, destructive=false, idempotent=false

Input `{ id | key | audioVersionId, state?, comment? (at most 500 characters), contentMarker? }`, with a state, a comment or both. Adds an
entry to the review history of an asset, or of one recording version (`audioVersionId`, from `library_list_reviews`), in
the token owner's name (Git Issue #40). A token sets `aiChecked` only, and never over a person's `nativeReviewed` or
`problemFound`: both are `FORBIDDEN`. A problem goes in a comment; a person decides. `contentMarker`
is the one of the `library_get_asset` answer that was checked (the one of `library_list_reviews` only when read before the
content), for a recording too: when the content
changed since, nothing is stored and the answer is `CONFLICT`. A ui_text, or neither a state nor a
comment, is `VALIDATION`; a deleted asset or an unknown recording is `NOT_FOUND`. Same as
`POST /api/library/assets/:id/reviews` and `POST /api/library/audio-versions/:versionId/reviews`.

### `library_upsert_assets`

- **Requires**: `edit`
- **Annotations**: readOnly=false, destructive=false, idempotent=true

Input `{ language, type, items, dryRun?, expectedPlanHash? }` (`expectedPlanHash` is required when `dryRun` is false): up to 500 items of one `type` (`phoneme`, `grapheme`,
`word`, `syllable`, `sentence`, `ui_text`). Each item is matched to an asset of the language by its natural key (`text`;
`label` for a phoneme; `uiKey` for a UI text; exact, case-sensitive, NFC) and created, changed or left alone. It never deletes.

| type | item |
|---|---|
| phoneme | `{ label, ipa? }` |
| grapheme | `{ text, notes?, sounds?: (phoneme label or id)[] }`: sounds are added, never removed |
| word | `{ text, segments, gloss?, tags? }`: segments in any form `library_create_asset` accepts; `segments: []` removes all of the word's segments (as `PATCH /api/words/{id}` allows) |
| syllable | `{ text }` |
| sentence | `{ text, gloss? }` |
| ui_text | `{ uiKey, text }`: a translation. A key without English or with other placeholders is a conflict; a new or reworded translation is a draft made from the English as it is now. English is `VALIDATION`: it comes from the app's file |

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
already have sounds), then syllables and sentences; UI text (`ui_text`) translations once their English is imported.

### Languages

The languages tools call the languages service, so they answer what the REST languages API answers. A language's
`code` is permanent; its `status` moves through the machine `draft` (In setup) → `active` ⇄ `draft`, `draft` /
`active` → `retired`, `retired` → `active`. The reads are open to any token; the writes need an `edit` token whose
owner is an editor, and each logs `languageCode` on its write line.

### `languages_list`

- **Requires**: `read`
- **Annotations**: readOnly=true, destructive=false, idempotent=true

Input `{ status? }`: a non-empty list of `draft`, `active`, `retired` (left out: every language). Returns
`{ languages }`: the array `GET /api/languages[?status=…]` returns (code, names, `games` (how many games, or games and
books, have a language pack), `status`, `allowedTransitions`, `script`, `direction` (`ltr` or `rtl`) and the library
`counts`). `gamesInProduction` and `gamesInDevelopment` are the old model's split of `games`; they are still answered in
this release and go in a later one, so read `games` (Git Issue #45). The `code` is what every other tool takes as
`language`. The description tells the model to pass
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
(games, graphemes, phonemes, words, library assets, library snapshots, kept recordings or app contents) is `CONFLICT` with
a message ending `; retire it instead` (use `languages_change_status`); an unknown one is `NOT_FOUND`. A Publish takes a
snapshot of each language whose games use its library, so such a language can only be retired, even emptied; the message
says when snapshots are the only reason.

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
language), as `pickLiveVersion` decides (spec 029). Since #121 it is not what ships: a version ships once its language's manifest
pins it, and REST's `pinnedBy` (`[{ id, name, langCode }]`, absent when no manifest pins the version) names those
manifests; the language manifest's pins are what the next Publish ships, and a pinned version cannot be deleted.
`inLiveRevision` is true when the live revision's language files list the version: what devices get now. `status` is still returned, as REST does, but it is the old development/production channel, which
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
returns (with `pinnedBy`), each version with `newest` and `inLiveRevision`. Any other input field is `VALIDATION`. `engineSlug` is
matched exactly, as on REST: `"FTM"` answers an empty list, not `VALIDATION`.

### `content_items_get`

- **Requires**: `read`
- **Annotations**: readOnly=true, destructive=false, idempotent=true

Input `{ id }`. One version, as `GET /api/content-items/:id` returns it (with `pinnedBy`), with `newest` and `inLiveRevision` (read against
every version of its slot). An unknown id is `NOT_FOUND`; one that is not a UUID is `VALIDATION`.

### `content_items_get_provenance`

- **Requires**: `read`
- **Annotations**: readOnly=true, destructive=false, idempotent=true

Input `{ id, revision?, language?, maxItems? }` (`maxItems` 1 to 200, default 50). Where a version came from and what its
Publish was made from (Git Issue #58): what `GET /api/content-items/:id/provenance` answers, with its lists capped at
`maxItems` and counted (`languagesTotal`, `appsTotal`, `assetsTotal`, each with a `...Truncated` flag). `origin` is the
upload: user id, role, time and the ZIP's SHA-256. `published` is the Publish or rollback that shipped it last, or
`revision`: per language, the library snapshot, `reviewStates` (counts over every asset) and `assets`, with fingerprints
and review states as they were then. `assets` is null while several languages are answered: name one with `language`. A
part that was not recorded is null. People are ids and roles, never emails. An unknown id, or a `revision` that did not
ship the version, is `NOT_FOUND`.

### `content_items_update_notes`

- **Requires**: `edit`
- **Annotations**: readOnly=false, destructive=false, idempotent=true

Input `{ id, versionNotes }`: the `PATCH /api/content-items/:id` body plus the version's id. The notes are replaced
(trimmed, at most 2,000 characters; `""` clears them) and nothing else changes. Returns the version as
`content_items_get` does. Anything besides the notes is `VALIDATION`; an unknown id is `NOT_FOUND`.

### Game asset requirements: reads

The three requirements tools call the requirements service, so they answer what the `GET /api/requirements/...` reads
answer (PIN P3). An engine's list says what a language's library must have for the game; a book's list holds only its
additions and replacements on top of its engine's. Versions and the change log stay REST-only; saving, activating, dry
runs and imports are the admin tools below (Git Issue #113). All three reads are open to any token. `savedBy` is the email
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

### `requirements_list_missing`

- **Requires**: `read`
- **Annotations**: readOnly=true, destructive=false, idempotent=true

Input `{ engineSlug, coreSlug?, language, maxItemsPerRule? }` (`maxItemsPerRule` 1 to 200, default 50). What a game
still needs in a language (spec 086, issue #86): the same check as `requirements_check`, focused on the gaps. Returns
`{ engineSlug, coreSlug, languageCode, status, app, byType, rules }`. `rules` holds only the rules that are not
`complete`, each with `needed`, `matching`, `passing`, `short`, `status`, `allMustPass`, `note` and at most
`maxItemsPerRule` of its failing items (`failing`, each `{ key, text, failed }`), with `failingTotal` and
`failingTruncated`. `byType` sums them per asset type: `short`, the passing items its rules still need (an item that
fails a blocking check is not passing, so fixing it lowers `short`; a sum over the type's rules, so an upper bound
when they overlap), `missingAudio` (items not fully recorded: they fail an `audioRequired` check, a recording or sound
is missing) and `failingItems`, each item counted once. Sounds are phonemes, and an item's missing recording is a
missing sound. A rule's `note` says why it matched nothing and may quote text a person typed. `app` is the language's
app entry whose key is exactly the engine (`ftm`) or `engine:book` (`crwp:the-cat`) (`appKey`, `appId`, `state`,
`visible`, `problems`, as `language_apps_list` shows it: since #121 from the language manifest), or null when the language has no app with exactly that key:
a book engine's apps are keyed by book, so an engine-level call on one (`{ engineSlug: "crwp" }`) has `app: null`;
pass `coreSlug` for a book engine. The result is size-limited: at most `maxItemsPerRule` (default 50, at most 200)
failing items per rule; the rules and types are bounded by the list. No requirement rule checks images, so none are
reported. Errors as `requirements_check`; no list is `no-requirements` with no rules.

### Game asset requirements: admin tools

Git Issue #113: REST's admin-only `/api/requirements` writes, for an `edit` token whose owner is an admin (`Requires`:
`admin`). They take `{ engineSlug, coreSlug? }` like the reads and call the service the routes use, so every rule is
REST's: rule keys unique in a list, a game's list with at least one rule, a "used by" app that exists, a list's first
version in force at once. A refusal is `VALIDATION` with REST's message and details. An unknown engine or book is
`NOT_FOUND`, pointing to `engines_list` and `engines_list_cores`; an unknown language, pointing to `languages_list`; an
unknown version, with no next step (no tool lists a list's versions). A version is returned
as `GET …/versions/:revision` returns it (`savedAt` an ISO string). Each call logs its `engineSlug` (and `coreSlug`).

### `requirements_save`

- **Requires**: `admin`
- **Annotations**: readOnly=false, destructive=false, idempotent=false

Input `{ engineSlug, coreSlug?, note?, rules, baseRevision? }`: the `POST /api/requirements/:slug[/cores/:core]` body.
Returns the new version. A stale `baseRevision` is `CONFLICT` (`REQUIREMENTS_REVISION_CONFLICT`, with
`latestRevision`); without one the save always goes through.

### `requirements_activate`

- **Requires**: `admin`
- **Annotations**: readOnly=false, destructive=false, idempotent=true

Input `{ engineSlug, coreSlug?, revision }`, as `POST …/versions/:revision/activate`. Returns the version, now in force;
the version in force again changes nothing.

### `requirements_dry_run`

- **Requires**: `admin`
- **Annotations**: readOnly=false, destructive=false, idempotent=true

Input `{ engineSlug, coreSlug?, language, rules }`, as `POST …/dry-run`. Checks the language against the rules in place
of the scope's own list and returns what `requirements_check` returns. Stores nothing.

### `requirements_import`

- **Requires**: `admin`
- **Annotations**: readOnly=false, destructive=false, idempotent=false

Input `{ engineSlug, coreSlug?, file }`, where `file` is the `asset-requirements.json` an engine or book ZIP carries
(`{ formatVersion: 1, note?, rules }`), as `POST …/import` takes it. Returns the version with `created`: false when the
rules equal one of the list's versions (nothing saved, that version returned).

### Recording worklist

### `recording_worklist_get`

- **Requires**: `read`
- **Annotations**: readOnly=true, destructive=false, idempotent=true

Input `{ language, type? (grapheme|syllable|word|sentence), neededBy? (any|<app id>), limit? (1-100, default 50), offset? }`.
What still needs a recording in a language (Git Issue #41), as `GET /api/languages/{code}/worklist`: `{ languageCode,
counts, games, toCreate, items, total, limit, offset }`. `items` are the library items not fully recorded, those a game switched
on in the language needs first; each has `neededBy` (the games), `pendingDraft` (a recording sent for it waits for review: do not send
another; null for a letter) and, for a letter, its unrecorded `sounds`, each with its own `pendingDraft`. `counts` and `games` describe the whole worklist, whatever the filter; a game's `short` is how
many more items its rules ask for that pass (0: every rule is met, and it needs nothing recorded); its `notInLibrary` is how many
items its rules ask for beyond the library items that match them (an upper bound: one new item can count for several
rules). `toCreate` says what to create, narrowed by `type` and `neededBy`: `{ type, upTo, tag, maxTextLength, neededBy }`, so
many new items of one kind; they are no library items and nothing is stored, and rules about phonemes or about items an app
uses have none. An item whose text is over a rule's blocking longest text does not count as in the library there (a new one
replaces it), unless every matching item must pass. Ask a person which items to add. Send a recording with `library_set_audio`: it
is a draft, so the item stays until a person accepts it. An unknown language is `NOT_FOUND`; a `neededBy` that is no
game switched on in the language is `VALIDATION`.

### Review assignments

Only on a server whose `REVIEWERS_ENABLED` is on (off by default): elsewhere these three tools do not exist.

Who reviews which assets by when (Git Issue #62, roadmap F17). A person answers the checks in the CMS, signed in, and
changes or cancels an assignment there: no tool does. No tool lists who can be assigned either: the person names the
reviewer. `reviewer` and `createdBy` are shown only to an `edit` token whose owner has an editor role, and are null
for any other.

### `review_assignments_create`

- **Requires**: `edit`
- **Annotations**: readOnly=false, destructive=false, idempotent=false

Input `{ language, selection { type (grapheme|syllable|word|sentence), review? (a review state, or changed), from, to },
checklist (text-audio|audio|text), reviewerEmail, dueOn (YYYY-MM-DD, UTC), title? }`. `changed` picks the assets whose content
changed since their review, as `library_list_assets` does. As `POST /api/review-assignments`, with the
reviewer's email in place of an id. `from` and `to` count in the library list's order (by text) after the `review`
filter, both included, at most 500 assets; what is added later does not join. Returns `{ assignment, leftOut }`;
`leftOut` counts assets without a recording when only audio is asked about. An email that is not an active admin or
editor, a due date that has passed, or a range that matches nothing is `VALIDATION`; an unknown language is `NOT_FOUND`.

### `review_assignments_list`

- **Requires**: `read`
- **Annotations**: readOnly=true, destructive=false, idempotent=true

Input `{ language?, reviewer? (me|<user id>), state? (open|overdue|done|cancelled), limit? (1-100, default 50), offset? }`.
As `GET /api/review-assignments`: `{ items, total, limit, offset }`, overdue ones first, then open ones, both by due
date, then done and cancelled ones, the newest first. `progress` counts assets: `items`, `done`, `problems`. A caller who
gets no names can only ask for `reviewer: me` (`FORBIDDEN`).

### `review_assignments_get`

- **Requires**: `read`
- **Annotations**: readOnly=true, destructive=false, idempotent=true

Input `{ id }`. As `GET /api/review-assignments/{id}`: the assignment with its `items` in order, each with the asset's
text now, `deleted`, and its `checks` with `verdict` (`ok`, `problem`, `skipped`, or null while open), `comment` and, for
editors, `answeredBy` (an email). An unknown id is `NOT_FOUND`.

### Game developer spec

The game developer spec (CLT-131) is Markdown in this repository, `docs/game-developer-spec/`, served publicly at
`GET /api/public/developer-spec` (the index) and `GET /api/public/developer-spec/{id}` (a document), and returned whole
by the tool below. It is Curious Learning's own text, reviewed in pull requests, not text an uploader typed. **A feature
that changes how games are built, packaged, uploaded, checked or delivered (upload fields, ZIP checks, slugs, Publish,
the Manifest v2 files, requirements, the tools a game team uses) updates the spec in the same pull request**, and bumps
its version (the spec's section 15).

### `developer_spec_get`

- **Requires**: `read`
- **Annotations**: readOnly=true, destructive=false, idempotent=true

Input `{ id? }`: `game-developer-spec` (the default), `asset-requirements` or `parent-app-contract` (how the parent
app reads the published Manifest v2 files, issue #87). Returns `{ id, title, version, updated,
url, markdown, documents }`: the document's front matter fields, its absolute public URL (`PUBLIC_API_BASE`, else the
`/api/mcp` request's origin), its whole Markdown (each document is kept below half of `MCP_MAX_RESULT_BYTES`'s default,
so it is never cut), and every document's `{ id, title, version, updated, bytes, url }`. An unknown id is `NOT_FOUND`
naming the ids that exist; a malformed one, or any other field, is `VALIDATION`.

### Gameplay data: schema apps and their documents

The gameplay data tools (CLT-158) call the services the `/api/apps` routes use, so they answer what those routes
answer. A **schema app** is a game whose gameplay data (levels, feedback texts and the like: one document per name and
language, "app contents") the CMS checks against a JSON Schema. It is not a Manifest v2 language app (`ftm::spanish`,
the language-apps feature), and every description says so (PIN P8). Inputs say `language`; results keep REST's
`langCode`. App names, document names and the documents are text people typed, and the descriptions say so. URLs are
absolute (`PUBLIC_API_BASE`, else the `/api/mcp` request's origin). App and schema management (creating an app, saving,
importing or activating a schema) is for admins: the admin tools ("Schema apps: admin tools", Git Issue #113).

**Large documents (D16, PIN P2).** `app_contents_get` takes an optional `path`, a JSON pointer (RFC 6901): `/Levels/0`
is the first level, `""` (or no `path`) the whole document. When the value at `path` is above `MCP_MAX_RESULT_BYTES`
(default 262,144 bytes, measured as compact JSON in UTF-8) the answer leaves `data` out: `truncated` is true, and
`outline` lists the value's children in order, each with its `path`, `key`, `type`, `bytes` and, for an object or an
array, `count`. The outline holds at most 1,000 children (`count` gives the total), and `hint` names the next call.
FTM's English language file is about 260 KB as compact JSON: whole, it comes back as an outline, and each level whole.
A result carries its data twice (as structured content and as its JSON text), so an answer can be about twice the
limit.

**A 1 MB document (PIN P4)** goes in with one `app_contents_create` or `app_contents_update` (`data`): the
`/api/mcp` body limit is 8 MB. It comes back in parts, following the outlines: the whole document, then each part
that fits whole. A part is one value (a pointer has no ranges), so a document whose big array holds many small items
takes one call per item: FTM English's 150 levels are 150 reads, against `MCP_RATE_MAX` (120 requests a minute).
Editing one level is three calls (the outline, the level, a `{ path, value }` update).

**Not tools:** the document's versions and history (`app_contents_list_versions`, `app_contents_get_version`) are
deferred to the iteration with versioning (Nov 20 audit); `GET /api/apps/:id/contents/:contentId/versions` lists
them on REST. JSON Patch is deferred too (D16).

### `apps_list`

- **Requires**: `read`
- **Annotations**: readOnly=true, destructive=false, idempotent=true

Input `{}`. Returns `{ apps }`: the array `GET /api/apps` returns, each app with its `id` (what the other tools take as
`appId`), its active `schemaRevision`, its `contentCount` and its `engineSlug`: the engine whose gameplay data schema
it holds (spec 040), or null while an admin has not linked it. An engine has at most one app, so an AI client finds an
engine's schema by its `engineSlug` and reads it with `apps_get_schema`.

### `apps_get_schema`

- **Requires**: `read`
- **Annotations**: readOnly=true, destructive=false, idempotent=true

Input `{ appId }`. The active schema version, as `GET /api/apps/:id/schema` returns it: `compiled` is the JSON Schema
every save is checked against, `definition` the CMS's own form of it, `publicSchema` the schema of the document the
game is served. An unknown app, or one without a schema yet, is `NOT_FOUND`, pointing to `apps_list`.

### `app_contents_list`

- **Requires**: `read`
- **Annotations**: readOnly=true, destructive=false, idempotent=true

Input `{ appId, language? }`: REST's `?lang=`, named `language`, matched exactly. Returns `{ contents }`: the array
`GET /api/apps/:id/contents?proposed=true` returns, without the documents: the proposed documents (Git Issue #120,
`proposed: true`, created with a token and not accepted yet) are listed too. An unknown app is `NOT_FOUND`, pointing to `apps_list`.

### `app_contents_get`

- **Requires**: `read`
- **Annotations**: readOnly=true, destructive=false, idempotent=true

Input `{ appId, contentId, schemaRevision?, path?, draft? }`. The document as `GET /api/apps/:id/contents/:contentId`
returns it: the version the game is served, else the newest live one (`schemaRevision` picks that revision's live
version; `draft: true` its pending draft, as `?draft=true`; `drafts` lists the pending ones). A proposed document is
read only with `draft: true` (`NOT_FOUND` otherwise). `data`
is the value at `path`, and `path`, `type`, `bytes`, `limitBytes` and `truncated` are added; above the limit, `outline`,
`count` and `hint` take the place of `data`. A pointer that names nothing is `NOT_FOUND`, saying what is there instead;
one that is not a pointer is `VALIDATION`. An unknown document, or one without a version for `schemaRevision`, is
`NOT_FOUND`, pointing to `app_contents_list`; so is `draft: true` when there is no pending draft for the revision.

The edit tools below need an `edit` token whose owner is an editor, as the REST routes need an editor. Each write logs
`appId` and `contentId` on its write line. Git Issue #120: the version a create, update or resolve writes is a pending
draft (`version.draftStatus: "pending"`): never live, never served; the document's public URL keeps serving the live
version until a person signed in to the CMS with a session accepts the draft (it is checked again and stored as the
live version, `source: "accepted"`) or discards it. No tool and no token can accept or discard one. A newer draft for
the same revision supersedes the earlier one (`superseded`). A token may rename a document; moving it to another
language, deleting any document but a proposed one, and writing data to an app without schema versions are `FORBIDDEN`. Keep
the client asking before each of these writes all the same. The service checks every save against the
schema; a refusal it answers with a 422 (`CONTENT_INVALID`, `SCHEMA_REVISION_UNKNOWN`, `CONTENT_VERSION_UNKNOWN`) is
`VALIDATION` with REST's message and details (PIN P11), and a name already used in that language is `CONFLICT`. The
results of create, update and resolve leave the document out, with its size as `bytes` (PIN P3): read it with
`app_contents_get`. A document is at most 5 MB as compact JSON (5,242,880 bytes), REST's body limit for
`/api/apps`: a create or an update that would save a bigger one, after a path change too, is `VALIDATION`, and
nothing is saved (`/api/mcp` itself takes 8 MB bodies).

### `app_contents_create`

- **Requires**: `edit`
- **Annotations**: readOnly=false, destructive=false, idempotent=false

Input `{ appId, name, language, data, schemaRevision? }`: the `POST /api/apps/:id/contents` body, with `language` for
`langCode`. `data` is the whole document, checked for the target revision (the active one by default) and stored as a
pending draft of a **proposed document** (`proposed: true`, Git Issue #120): no content and no version exist yet, so
the app's document count, schema activation and Publish do not see it, `app_contents_list` lists it, and its public
URL answers 409 `CONTENT_VERSION_MISSING` until a person accepts the draft, which makes it a document with the same
id. Its name must be free among the app's documents and proposed documents in that language (`CONFLICT`). Returns the
new document as `GET .../contents/:contentId?draft=true` would, without `data`, with `bytes`.

### `app_contents_update`

- **Requires**: `edit`
- **Annotations**: readOnly=false, destructive=false, idempotent=false

Input `{ appId, contentId, name?, language?, data?, path?, value?, schemaRevision?, basedOnVersionId? }`: REST's PATCH
rules, with a token's limits above. `data` writes one new version (a pending draft) for the target revision; a rename
alone writes none; a language change is `FORBIDDEN`. On a proposed document every change is a new draft of it (a
rename too). A token adopts nothing (Git Issue #120): a document served as legacy stays so, and a previous release's
edit stays to be seen. Instead of `data`, `path` and `value` change one value (D16, PIN
P5): the tool reads the pending draft for the same `schemaRevision` when there is one (so path changes add up in one
draft), else the document as `app_contents_get` shows it, replaces the value at `path` (which must already be there: a path change never
adds; `""` is refused, send `data`), and saves the whole document, checked like any save, with `basedOnVersionId` set
to the version it read. `basedOnVersionId` goes with `data` only; it must be a version of the document and is recorded, but it isn't
checked to be the newest, so the later of two edits wins, as on REST. Returns the document without `data`; `version` is the new version.

### `app_contents_delete`

- **Requires**: `edit`
- **Annotations**: readOnly=false, destructive=true, idempotent=false

Input `{ appId, contentId }`. Deletes a proposed document (`proposed: true`, a token created it and nobody accepted
its draft) with its drafts, as `DELETE .../contents/:contentId` does; any other document (a live version, or a stored
document served as legacy) is `FORBIDDEN`, since the game may be served it. There is no undo. Returns `{ appId, contentId, deleted: true }`. The
`destructiveHint` is set by hand (PIN P6): the registry's check covers `<domain>_delete` names with a one-word domain.

### `app_contents_prepare_version`

- **Requires**: `edit`
- **Annotations**: readOnly=false, destructive=false, idempotent=true

Input `{ appId, contentId, schemaRevision, fromVersionId?, path? }`: `POST .../versions/prepare`. Copies a version (the
one `app_contents_get` shows, or `fromVersionId`) and checks the copy against `schemaRevision`; it stores nothing.
Returns `schemaRevision`, `schemaVersion`, `basedOnVersionId`, `ok`, every problem as `issues`, and the copy under the
same limit as `app_contents_get` (`path` reads a part). It is an `edit` tool because REST keeps it for editors, so it
is logged as a write.

### `app_contents_resolve`

- **Requires**: `edit`
- **Annotations**: readOnly=false, destructive=false, idempotent=false

Input `{ appId, contentId, schemaRevision? }`: `POST .../resolve`. Re-resolves the references of the live version for
the revision (the active one by default; a reference names a letter, sound, syllable, word or sentence of the language
library, the last two since Git Issue #114) and saves the result as a new version (`source: "re-resolve"`), a pending
draft like any token's write. A token adopts nothing: a document stored before versioning (served as legacy), or one
the previous release edited, is re-resolved from its stored document into the draft, and stays served as it is. A
document with a live version but none for that revision is `CONFLICT`, pointing to `app_contents_prepare_version`. Returns the
document without `data`; `version` is the new version.

### `app_contents_copy_to_language`

- **Requires**: `edit`
- **Annotations**: readOnly=false, destructive=false, idempotent=false

Input `{ appId, contentId, language, name?, schemaRevision?, dryRun?, choices? }`: `POST .../language-version` (Git
Issue #55). Copies the source document's live version for the revision (the active one by default) and fills each
reference with the target language's item of the same library key (`fr.word.cat` for `en.word.cat`; a sound: the
target sound of the same-key letter and phoneme), or with the item `choices` names for that source item
(`{ type, sourceId, targetId }`, for every reference to it). When a reference cannot be filled, nothing is stored:
`missing` lists each one (`path`, `type`, `sourceId`, `label`: the source item's text) and `missingByType` counts them
per kind. A key with a collision suffix (`-2`, `-3`, …) on either side, or a slug several target items share, is never
matched by itself: `needsChoice` lists the reference with its `candidates` (`id`, `label`), and only a choice fills it.
`matched` lists every filled reference (`path`, `type`, `sourceId`, `targetId`, `label`, `targetLabel`, `chosen`) so
each pairing can be checked, and `pendingDraft` names the target document's draft waiting for review, which storing
replaces (`supersededDraftId` in the stored answer). When everything is filled and `dryRun` is not true, the filled document is checked like any save
(`VALIDATION` with REST's details, for example a choice of another language's item) and stored as a pending draft
(`source: "generated"`) of the target language's document named `name` (default the source's), or of a new proposed
document. The result is a draft for every caller; only a person signed in to the CMS accepts it. The target language
must differ from the source's (`VALIDATION`); a source without a live version for the revision is `CONFLICT`. Returns
`{ sourceContentId, sourceVersionId, langCode, name, schemaRevision, schemaVersion, references, filled, missing,
missingByType, ready, dryRun, content }`, `content` being the document without `data` (null when nothing was stored).

### Schema apps: admin tools

Git Issue #113: REST's admin-only `/api/apps` writes, for an `edit` token whose owner is an admin (`Requires`:
`admin`); every other token neither sees nor can call them, and REST keeps refusing every bearer token on those
routes. They call the services the routes use, so every rule is REST's: a name unique among the apps, an absolute http
or https URL without credentials, an engine linked to at most one app (`CONFLICT` naming the other app). A service 422
is `VALIDATION` with REST's message and details; an unknown app is `NOT_FOUND`, pointing to `apps_list` for the app
ids. The deprecated `schema` field of a create or update body is not offered. Each call logs its `appId`.

No tool activates a schema version (Git Issue #83): activating one changes what the apps are served at once, so only an
admin signed in to the CMS does it (`POST /api/apps/:id/schema/versions/:revision/activate` is session-only). For the
same reason a token saves no first version of an app, which is active at once: `apps_create` takes no definition, and
`apps_save_schema_version` with `baseRevision: null` is `FORBIDDEN`, its next step naming the CMS.

### `apps_create`

- **Requires**: `admin`
- **Annotations**: readOnly=false, destructive=false, idempotent=false

Input `{ name, url, engineSlug? }`: the `POST /api/apps` body without `definition` (Git Issue #83). The app has no
schema until an admin signed in to the CMS saves its first version. Returns the app as `GET /api/apps/:id` does.

### `apps_update`

- **Requires**: `admin`
- **Annotations**: readOnly=false, destructive=false, idempotent=false

Input `{ appId, name?, url?, engineSlug? }`: the `PATCH /api/apps/:id` body without `schema`. `engineSlug: null`
unlinks the app; a field left out stays. Returns the app.

### `apps_delete`

- **Requires**: `admin`
- **Annotations**: readOnly=false, destructive=true, idempotent=false

Input `{ appId }`. Deletes the app and its schema versions, as `DELETE /api/apps/:id` does; an app that still has
documents is `CONFLICT`. Returns `{ appId, deleted: true }`.

### `apps_check_schema`

- **Requires**: `admin`
- **Annotations**: readOnly=false, destructive=false, idempotent=true

Input `{ appId, definition }`. Checks the definition against the app's latest version, as
`POST /api/apps/:id/schema/check` does: `{ ok, errors, warnings, compiled, publicSchema, versionSuggestion }`. Stores
nothing.

### `apps_import_schema`

- **Requires**: `admin`
- **Annotations**: readOnly=false, destructive=false, idempotent=true

Input `{ appId, from: "upload", schema }` or `{ appId, from: "app-url" }`, as `POST /api/apps/:id/schema/import`
takes. Converts the JSON Schema to a definition and checks it; stores nothing. A schema that cannot be fetched or
converted is `VALIDATION` with REST's message and details; an uploaded schema above 5 MB is `VALIDATION`.

### `apps_save_schema_version`

- **Requires**: `admin`
- **Annotations**: readOnly=false, destructive=false, idempotent=false

Input `{ appId, definition, baseRevision, importedFrom? }`, as `POST /api/apps/:id/schema/versions` takes. Returns the
version with `created` (false when the definition equals the latest version's: nothing is saved). A stale
`baseRevision` is `CONFLICT`; a definition that fails the check is `VALIDATION`; a definition above 5 MB as compact JSON
is `VALIDATION`. The version stays inactive until an admin signed in to the CMS activates it. `baseRevision: null` (an
app's first version, active at once) is `FORBIDDEN` (Git Issue #83).

### Language apps

The language app tools (spec 039, CLT-236) call the service of the Apps tab's routes
(`/api/languages/:code/apps`, CLT-213), so they answer what REST answers and apply the same rules. A language app is one
game (`ftm`) or one book of a game (`crwp:the-cat`) in one language; it is not a schema app of `apps_list`. Each tool
takes `language` (the code, trimmed and lower-cased as on REST) and returns the language's app list as
`GET /api/languages/:code/apps` does: `{ langCode, apps, visibleCount, manifest }`, each app with its `appKey`, `state`,
`title`, `defaultTitle`, `isDefaultTitle`, `order`, `packs`, `icon`, `engine`, `problems` and `visible`. Since #121 the
list is the language manifest (`manifest: { id, version, state }`, as `game_manifests_get` reads it; a language whose
manifest is in `development` is not published, #122): its games in order with
the versions it pins (each pack with `newest`, the newest version of its part), then the games that have a language
pack but are not in it, as `removed`, with their default title and no saved order. Every write changes the language
manifest (a new version, recorded with the token's owner) and nothing else (#124: the old override rows are no longer
written). Titles are text a person typed, and the descriptions say so. No tool publishes or rolls back, and none moves a single
pin: `language_apps_set_state` to `removed` and then `on` adds the game again at the end of the list, pinned to the
newest ready version of every part (the newest if none is ready yet, which then shows as a problem), which is the
only way a tool changes a pinned version. A game added before its core has no core pin, which no later upload fills:
it stays out of Publish until it is added again or an editor pins the core. A change reaches learners at the next
Publish, which a person starts in the CMS. The list is open to any token; the writes need an `edit` token whose
owner is an editor, record the owner's email on the manifest, and log `languageCode` and `appKey` on their write line.

### `language_apps_list`

- **Requires**: `read`
- **Annotations**: readOnly=true, destructive=false, idempotent=true

Input `{ language }`. Returns the language's app list, as `GET /api/languages/:code/apps`. An unknown language is
`NOT_FOUND`; a malformed code is `VALIDATION`. An `upload` token can call it (and no other tool of this section).

### `language_apps_set_state`

- **Requires**: `edit`
- **Annotations**: readOnly=false, destructive=false, idempotent=true

Input `{ language, appKey, state }`: `state` is `on`, `off` (kept in the list, not published) or `removed` (taken out of
the language manifest, its title with it: it stays in the list, not visible and not published; left out of
`language_apps_set_order`; set it back to `on` to add it again at the end with its default title, pinned to the newest
ready version of each part, else the newest). The body and the rules of `PUT /api/languages/:code/apps/:appKey/state`.
Returns the app list after the change. An unknown language, or a key that is not in the list, is `NOT_FOUND`.

### `language_apps_set_title`

- **Requires**: `edit`
- **Annotations**: readOnly=false, destructive=false, idempotent=true

Input `{ language, appKey, title }`: `title` is trimmed and at most 200 characters; `null`, `""` or blank clears it and
the default title comes back (`PUT /api/languages/:code/apps/:appKey/title`). An app shown as removed is not a game of
the language manifest: `NOT_FOUND` (switch it on first). Returns the app list after the change.

### `language_apps_set_order`

- **Requires**: `edit`
- **Annotations**: readOnly=false, destructive=false, idempotent=true

Input `{ language, appKeys }`: every app of the language that is not removed, each exactly once, in the new order
(`PUT /api/languages/:code/apps/order`). A list that misses, repeats or names an unknown app is `VALIDATION` with
REST's message and details (one issue per key), and nothing changes. Returns the app list after the change. The write
line lists every key given as `appKey`.

### `language_apps_reset`

- **Requires**: `edit`
- **Annotations**: readOnly=false, destructive=true, idempotent=true

Input `{ language, appKey }`, as `DELETE /api/languages/:code/apps/:appKey/override`. Since #121 (spec A6) the game is
switched on in the language manifest with its default title and keeps its place (a game not in it is added at the
end). Nothing else is written (#124); the saved title and state are not kept anywhere. Returns the app list after it
(REST answers `204`). A game that is on with its default title is reset without change; a key that is not in the list
is `NOT_FOUND`.

### Publish status

The publish status tool (spec 085, issue #85) calls the revisions service the `/api/revisions` routes use, so it
answers what `GET /api/revisions/live` and `GET /api/revisions/preview` answer. It is read-only and open to any token:
Publish and rollback stay session-only REST routes that a person starts in the CMS, and the revisions feature has no
write tool. People are shown as `{ userId, role, active }` (from the users table, removed users included; null for an
email the CMS does not know), never by email. App titles are text a person typed, and the descriptions say so.

### `revisions_get_status`

- **Requires**: `read`
- **Annotations**: readOnly=true, destructive=false, idempotent=true

Input `{ language?, maxItems? }` (a language code, trimmed and lower-cased; `maxItems` 1 to 200, default 50). Returns
`{ live, running, languages, languagesTotal, languagesTruncated, pending, pendingError }`:

- `live`: the live revision, that is the last successful Publish or rollback (`number`, `startedAt`, `finishedAt`,
  `publishedBy`, `rollbackOf`, `summary`, `warnings`), or null before the first Publish. A later failed attempt may have
  left newer language files in the bucket (they are written before the index), so a fresh install can see newer
  content than `live` says; a person can then roll back to the live revision in the CMS to put its files back (#182).
  `running`: a Publish or rollback running now (`number`, `startedAt`, `releasesAt`, `startedBy`), or null.
- `languages`: each language of the live revision's files (`live: { revision, appIds }`: every Publish rewrites every
  published language's file, so each live language is live at the live revision) and each language the next Publish
  would add (`live: null`), by code, with `pendingChange` (`added`, `dropped`, `changed`; null when nothing would
  change, or when the preview failed and `pendingError` is set).
- `pending`: the preview, as `GET /api/revisions/preview` answers it (`comparedTo`, `summary`, `anythingToPublish`,
  `changes`, `problems`, and after a rollback `rollbackWarning`: #121, the apps whose pinned packs differ from the
  live files, as `{ code: REPUBLISHES_CURRENT_PINS, liveRevision, rollbackOf, message, apps, appsTotal, appsTruncated }`;
  its apps follow `language` and `maxItems` like the other lists, and it is left out when none is left). When the preview fails with an API error (a 422 `V2_INVALID_FILE`), `pending` is null and
  `pendingError` is `{ code, message }`; the live part is still answered.
- Size limit (PRD R-38): every list holds at most `maxItems` entries: `live.warnings`, `languages`, each language's
  `live.appIds`, `pending.changes`, each change's `apps` and each side of its `order`, and `pending.problems`. Each has
  a count of all its entries and a flag set when some were left out: `warningsTotal`/`warningsTruncated`,
  `languagesTotal`/`languagesTruncated`, `appIdsTotal`/`appIdsTruncated`, `changesTotal`/`changesTruncated`,
  `appsTotal`/`appsTruncated`, `orderTruncated`, `problemsTotal`/`problemsTruncated`. Apart from these, `pending` is the REST preview.

With `language`, `languages`, `pending.changes` and `pending.problems` hold that language only; `pending.summary`,
`pending.anythingToPublish` and `pending.comparedTo` stay about the whole Publish. A known language that is neither
live nor pending is one entry `{ langCode, live: null, pendingChange: null }`, not an empty list. A language that is
live but was deleted from the CMS is still answered (the next Publish drops it); a code that is neither in the CMS, nor
live, nor in the pending changes is `NOT_FOUND` naming `languages_list`; a malformed code or any other field is
`VALIDATION`. It writes and records nothing. Each call runs a whole preview (the work of `GET /api/revisions/preview`)
and reads the live revision's files, so it is the costliest read tool; call it once per question. The live part and
the preview are read one after the other: if a Publish finishes in between, `pending.comparedTo.number` differs from
`live.number` for that one answer, and calling again gives a consistent one.

### Manifests

The manifest tools (#121) call the game-manifests service of the `/api/game-manifests` routes, so they answer what REST
answers. A manifest is a list of games for one language, each part (`engine`, `core`, `lang`) pinned to one version.
Each language has one **language manifest**, made by the CMS (`system`) at start-up or when the language is created,
and Publish builds the language's file from it: the pinned versions ship, and a new upload changes no pin. Study,
pilot and other manifests are kept but not published (#65). Both tools are read-only and open to any token, and show
people as `{ userId, role, active }`, never by email.

Each manifest has a `state` (#122): `development` (new manifests start here), `qa` (frozen: every change, REST, Apps
tab or language app tool, answers 409 `MANIFEST_IN_QA`) or `production` (reached only through Publish; manifests that
existed before #122 are here). No tool changes a state: promoting to QA (`POST /api/game-manifests/:id/promotion`,
refused while a game that would ship fails its asset check) and moving back (`POST /api/game-manifests/:id/demotion`)
need a person's session, as Publish does. A language manifest in `development` is never in the live files.

No `game_manifests_*` tool changes a manifest. An editor adds a game or moves a pin with the REST writes (`POST
/api/game-manifests/:id/entries`, `PUT /api/game-manifests/:id/entries/:appKey/pins/:kind` with `{ itemId }`), or
through the Apps tab and the language app tools above, which write the language manifest (removing a game and adding
it back pins the newest ready version of every part, the newest if none is ready yet, which then shows as a problem,
and puts the game at the end, with its default title). The web app's Manifests page uses the REST writes (#123).
A pinned version cannot be deleted (REST answers 409 `VERSION_IS_PINNED` naming the manifests; `content_items_*` show
them as `pinnedBy`). After a rollback the next Publish ships the pins again, not the rolled-back versions:
`revisions_get_status` carries the preview's `rollbackWarning`.

### `game_manifests_list`

- **Requires**: `read`
- **Annotations**: readOnly=true, destructive=false, idempotent=true

Input `{ language?, purpose?, state?, maxItems? }` (`maxItems` 1 to 200, default 50; `state` is `development`, `qa` or
`production`, #122). Returns `{ items, total, truncated }`: the manifests as `GET /api/game-manifests` lists them
(#121), each with its `state`, with `createdBy` and `updatedBy` as
`{ userId, role, active }` or null for `system` (the start-up step and a new language make language manifests).

### `game_manifests_get`

- **Requires**: `read`
- **Annotations**: readOnly=true, destructive=false, idempotent=true

Input exactly one of `{ id }` or `{ language }` (that language's language manifest), with `includeChecks?` and
`maxItems?` (1 to 200, default 50). Returns the manifest as `GET /api/game-manifests/:id` does, people as above, with
`entries` and `available` capped at `maxItems` and their `…Total` and `…Truncated`. `includeChecks` checks only the
entries the answer keeps, reading the language's library once. An unknown id or language is
`NOT_FOUND`; both or neither of `id` and `language` is `VALIDATION`. No tool changes a manifest or its state (#122).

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
(`MCP_UPSERT_CONCURRENCY`, default 1; start-up requires `2 x MCP_UPSERT_CONCURRENCY < PG_POOL_MAX` and warns below
`2 x MCP_UPSERT_CONCURRENCY + 2`). One that waits more
than 15 seconds gets `CONFLICT` ("Another library import is running; try again shortly"). The advisory lock is a try-lock:
an apply for a language that another instance is importing gets `CONFLICT` ("An import for <language> is already running;
try again shortly") at once, with its transaction rolled back. Both are safe to retry. Dry runs are not limited.

**On a very small pool, REST edits can stall an apply (known limitation, CLT-163).** The gate bounds the applies, not
the REST edits waiting on the rows an apply has locked. If such edits take every connection the apply's transaction
does not hold (2 of them at `PG_POOL_MAX=3`), the apply's next read (its replan or its reference check, which read on
the pool) waits `PG_POOL_CONNECT_TIMEOUT_MS` (10 s) and fails: the client gets `INTERNAL`, the transaction rolls back
and writes nothing, and the edits go through. Nothing is lost; call again, with a new dry run if the edits changed those
rows. The start-up warning below `2 x MCP_UPSERT_CONCURRENCY + 2` flags the smallest pools. Why the replan still reads on
the pool: `specs/021-library-mcp-tools/research.md`, R19 ("Pool trade-off").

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

**Audio and images** (base64, at most 5 MB decoded; each is a draft a person accepts before the apps get it):
`library_set_audio { "key": "sw.word.kitabu", "mimeType":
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

