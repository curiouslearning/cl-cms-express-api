# Contract: library and languages MCP tools

**Jira**: CLT-155. Input/output field names reuse the REST schemas (`library.validation.ts`, `phonics.validation.ts`,
`library.types.ts`, `phonics.types.ts`); this file states the tool-level shape. `docs/mcp-tools.md` is the
user-facing catalogue and must agree with it. `AssetRef` = exactly one of `{ id }` (uuid) or `{ key }`.
`type` = `grapheme | phoneme | word | syllable | sentence`. The language parameter is `language` everywhere (adapters map
it to REST `languageCode`). Audio and image URLs in results are absolute (`PUBLIC_API_BASE`, else the `/api/mcp` request
origin). These tools are served over `POST /api/mcp` (see the registry contract, part 2).

## Read tools (`requires: read`, `readOnlyHint: true`)

| Tool | Input | Output (REST equivalent) |
|---|---|---|
| `languages_list` | none | `Language[]` (`GET /api/languages`) |
| `library_get_summary` | `language` | `LibrarySummary` (`GET /api/library/summary`) |
| `library_list_assets` | `language`, `type`, `q?`, `tag?`, `audio? missing\|linked`, `usedBy? any\|none\|appId`, `sort? text\|updatedAt`, `limit?` 1-200 (50), `offset?` | `LibraryPage` (`GET /api/library/assets`) |
| `library_get_asset` | `AssetRef` | `LibraryAssetDetail` |
| `library_get_asset_usages` | `AssetRef` | `UsedByApp[]`-source usages (`GET /api/library/assets/:id/usages`) |
| `library_list_snapshots` | `language`, `limit?`, `offset?` | `LibrarySnapshotPage` (`createdBy` null unless caller is an editor) |
| `library_get_snapshot` | `{ id }` or `{ latest: true, language }` | `LibrarySnapshotDetail` |

## Write tools (`requires: edit`, `readOnlyHint: false`, acts as role `user`)

| Tool | Input | Output | Annotations |
|---|---|---|---|
| `library_create_asset` | discriminated union on `type`: `phoneme {language,label,ipa?}`; `grapheme {language,text,notes?}`; `word {language,text,segments[],gloss?,tags?}`; `syllable {language,text}`; `sentence {language,text,gloss?}` | the created asset view (+ `key`) | idempotent: no |
| `library_update_asset` | `AssetRef` + the type's update fields (no `language`; passing it is VALIDATION) | updated view | idempotent: yes |
| `library_delete_asset` | `AssetRef` | `{ deleted: true, id, key }`; blocked: `REFERENCED` with `usages` | destructive |
| `library_upsert_assets` | `language`, `type`, `items[1..500]`, `dryRun=true`, `expectedPlanHash` (required when `dryRun` is false) | dry run or apply: `{ dryRun, created[], changed[{key,before,after}], unchanged, conflicts[{item,index,reason}], planHash, applied? }` | idempotent: yes |
| `library_add_grapheme_sound` | `AssetRef` (grapheme), `phoneme` (id or label) | `Sound` | |
| `library_update_grapheme_sound` | grapheme `AssetRef`, `soundId`, `phoneme?`, `sortOrder?` | `Sound` | idempotent: yes |
| `library_remove_grapheme_sound` | grapheme `AssetRef`, `soundId` | `{ removed: true }` | destructive |
| `library_set_audio` | `AssetRef` (`assetId` or `assetKey`), `soundId?` (required for graphemes), `mimeType` (audio/mpeg, audio/wav, audio/ogg, audio/webm), `dataBase64` (<= 5 MB decoded) | the asset (or sound) view with audio state | idempotent: yes |
| `library_remove_audio` | `AssetRef`, `soundId?` | `{ removed: true }` | destructive |
| `library_set_image` | grapheme `AssetRef`, `mimeType` (image/png, image/jpeg, image/webp), `dataBase64` | `Grapheme` | idempotent: yes |
| `library_remove_image` | grapheme `AssetRef` | `{ removed: true }` | destructive |
| `library_create_snapshot` | `language` | `LibrarySnapshotDetail` + `unchanged: boolean` | idempotent: yes |

### Reference forms (A1, reusable reference resolver)

References inside items go through `library.references.ts`; each asset type registers the forms it accepts, and a new
form is one resolver entry (no new tool, no column). Storage is unchanged (`word_segments.sound_id`).

| Asset type | Reference | Accepted forms |
|---|---|---|
| word | `segments[]` item | a sound id; a grapheme (id or text); `{ grapheme: string; phoneme?: string }` (`phoneme` = label or uuid) |
| grapheme | `sounds[]` item | a phoneme id or label |
| syllable, sentence | references to other assets | id, key or text, through the same resolver |

A grapheme with one sound resolves to it; with several sounds and no `phoneme`, VALIDATION listing its phonemes and
naming the segment index; with none, VALIDATION. Sound ids pass through as in REST.

### Upsert item shapes (natural key in bold)

| type | item |
|---|---|
| phoneme | `{ **label**, ipa? }` |
| grapheme | `{ **text**, notes?, sounds?: (phoneme label or id)[] }` (sounds added, never removed) |
| word | `{ **text**, segments, gloss?, tags? }` |
| syllable | `{ **text** }` |
| sentence | `{ **text**, gloss? }` |

### Upsert behaviour

- Dry run (default): reads only; the plan and its `planHash`.
- Apply: `expectedPlanHash` is required (absent -> `VALIDATION`: "expectedPlanHash is required to apply: run a dry run
  first and pass its planHash"). In its transaction the `UpsertAssetsWorkflow` takes the per-language lock and locks
  the matched asset rows `FOR UPDATE` (step `lockAndReplan`), plans again on that locked state and compares the hash:
  different -> `CONFLICT` ("The library changed since the dry run; run the dry run again ..."), nothing written; any
  conflict in the plan -> `CONFLICT` with the conflicts in `details`; busy -> `CONFLICT` ("Another library import is running; try again shortly" after 15 s in the in-process gate, or "An import for <language> is already running; try again shortly" at once when another instance holds the language's import lock), safe to retry; otherwise it applies that plan in the same
  transaction (all or nothing, registry entries included); the result has the same shape with `applied: true`.
- Order hint (in the description): phonemes, graphemes (+ sounds), words, syllables, sentences.

## Errors (all tools)

`VALIDATION` (bad input, unsupported or mismatched media, > 500 items, > 5 MB), `NOT_FOUND`, `CONFLICT` (duplicate
text, plan hash, conflicting plan), `REFERENCED` (`details.usages`), `FORBIDDEN` (token may not call it), `INTERNAL`.
Each message ends with what to do next.

## Permission matrix

| Token | `tools/list` | calling a write tool |
|---|---|---|
| `upload` (any owner) | read tools | `FORBIDDEN` |
| `edit`, owner admin or user | read + write | acts as role `user` |
| `edit`, owner now contributor | read tools | `FORBIDDEN` |
| owner removed | token refused (no context) | n/a |
