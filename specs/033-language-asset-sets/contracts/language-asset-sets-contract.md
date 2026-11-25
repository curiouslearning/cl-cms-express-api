# Contract: Language asset sets (CLT-130, F25)

**Shared by**: `cl-cms-express-api` spec `033-language-asset-sets` and `cl-cms-react-app` spec `020-language-assets`.
The two copies are identical. **This contract describes what the code on branch `clt-130` does**; where a product
question is still open, it states the code's current answer and marks it PIN (section 9).

**Jira**: [CLT-130](https://curiouslearning.atlassian.net/browse/CLT-130) · builds on CLT-129 (requirements check),
CLT-202 (v2 format), CLT-206 (a language's app list), CLT-207 (the v2 generator) and CLT-209 (Publish).

## 1. What it is

For each language, the CMS works out the **asset set**: the language-library items the language's published apps use.
It lists that set in the language's v2 file, with each item's size, and **cross-checks** every published app
(required against available). The check **informs only**: nothing in it ever stops Publish (CLT-129 D18).

## 2. Terms

| Term | Meaning |
|---|---|
| Visible app | An app the spec 029 builder marks `visible` (state `on`, no problems): exactly what Publish ships (CLT-129 D17) |
| Check | CLT-129's requirements check of one game (or book) in one language, run for each visible app |
| Matched items | The library items of a rule's type that match its filter, whether or not they pass its checks |
| Asset set | Every item a visible app's rules matched, plus every item a live content document of the language points at; each key once |
| Key | The library's stable key, `<language>.<type>.<slug>` (keys, never ids: CLT-129 D16) |
| Size | Bytes of an item's stored files |
| Estimate | The sum of the set's known sizes, and how many sizes are unknown |
| Published | The language is Active and has at least one visible app: Publish writes its file |

## 3. `GET /api/languages/{code}/assets`

- **Access**: anyone signed in (a session or a bearer token), every role: admin, user, contributor. Read only.
- **Errors** (the API's error envelope): `401` signed out; `404 NOT_FOUND` "Unknown language "<code>"" for a language
  that doesn't exist; `400` for a malformed path parameter.
- **Answer** (`200`):

```json
{
  "langCode": "en",
  "published": true,
  "assets": [{ "key": "en.grapheme.a", "type": "grapheme", "size": 5327 }],
  "estimate": { "bytes": 539138, "unknownSizes": 0, "note": "Library assets only. …" },
  "apps": [
    {
      "appId": "ftm::en",
      "engine": "ftm",
      "book": null,
      "title": "Feed The Monster",
      "status": "blocking",
      "message": null,
      "rules": [
        {
          "key": "letters",
          "label": "Letters with their sounds",
          "assetType": "grapheme",
          "needed": 89,
          "matching": 89,
          "passing": 87,
          "short": 2,
          "status": "blocking",
          "note": null,
          "failing": [{ "key": "en.grapheme.q", "text": "q", "failed": [{ "type": "audioRequired", "severity": "blocking", "measured": null }] }]
        }
      ]
    }
  ]
}
```

| Field | Rule |
|---|---|
| `published` | `true` when the language is Active with at least one visible app (the v2 generator's publish rule) |
| `assets` | Sorted by key in plain code-unit order, each key once (section 4). `type` is the library type: `grapheme`, `phoneme`, `syllable`, `word` or `sentence` |
| `assets[].size` | Section 5: bytes, `0` without a file, `null` when not known |
| `estimate` | Section 5 |
| `apps` | The visible apps, in the app list's display order. A hidden app (off, removed, or with a CLT-206 problem) is neither checked nor counted |
| `apps[].status` | CLT-129's overall status (`complete`, `warnings`, `blocking`, `no-requirements`), or `check-failed` when the check answered an API error (for example a game or book removed meanwhile); `message` then says why, and `rules` is empty |
| `apps[].rules[]` | CLT-129's rule result: counts and status, with `failing` = the matching items that fail at least one check, by key (no ids) |

A language that isn't published still answers: its apps are checked and its set worked out, with `published: false`.
Any error other than an API error from a check fails the request (the route shows problems; Publish doesn't: section 6).

## 4. How the set is worked out

1. The spec 029 builder builds the language's app list; only visible apps count.
2. The language's library is **read once** (every source, the live registry rows, the app index). Every step below
   answers from that copy.
3. Each visible app's check runs against that copy. Every rule's **matched items** join the set, whatever their
   check result: a letter with no recording stays in the set, and its app's check names it.
4. Every letter and word that a **live content document** points at joins the set (the library's "used by any app").
   A document that points at one sound of a letter counts as that letter (PIN P9).
5. Each key appears once, sorted by key.

Sounds (phonemes) have no file of their own; they join only when a rule asks for them (PIN P10).

## 5. Sizes and the estimate

- Every library file's size is stored with its key whenever the file is stored: a letter's picture
  (`graphemes.image_bytes`), a letter sound's recording (`grapheme_sounds.audio_bytes`), a word's, syllable's or
  sentence's recording (`words`, `syllables`, `sentences`.`audio_bytes`). Uploads through the API, the MCP tools and
  the FTM loader all store it; removing a file clears it. Migration `0028_library_file_sizes` adds the columns,
  nullable.
- **An item's size** is the sum of its files: a letter's picture plus all its sounds' recordings; a word's, syllable's
  or sentence's recording. `0` when it has no file. `null` when one of its files has no stored size (stored before
  this feature) or the library no longer lists the item: **counted, never guessed** (PIN P3).
- **The estimate**: `bytes` = the sum of the known sizes; `unknownSizes` = how many are `null`; `note` = what it leaves
  out: "Library assets only. Audio the library has no type for yet (such as Feed The Monster's feedback audio) stays in
  the language packs and is not counted." (PINs P4, P7).

## 6. In the language file and at Publish

- `static/v2/languages/<code>.json` gains an **optional** top-level field `assets`, after `apps`: a list of
  `{ "key": string (min 1), "type": one of the five library types, "size": integer ≥ 0 or null }`, sorted by key, each
  key once. Adding an optional field keeps `schemaVersion: 2` (CLT-202 AC10). The writer schema stays strict
  (`$defs/asset`, `additionalProperties: false`), and the writer refuses assets out of key order or a key listed twice.
  Readers ignore fields they don't know. The field holds no download path (PIN P1, P6).
- **Publish** works out the set for each language it will publish, one language at a time, and passes it to the
  generator in the snapshot. The generator stays pure and sorts the set by key itself; the same snapshot gives the same
  bytes (CLT-207 AC7).
- **It informs only.** If a language's set can't be worked out, Publish logs a warning ("a language's asset set could
  not be worked out, so its file is published without it") and writes that file without `assets`. Each app whose
  check couldn't run is logged too. The set's items are never part of Publish's `MISSING_FILES` check (only packs and
  icons are). A language that won't be published gets no set.
- Each revision keeps the full JSON of every file it wrote, `assets` included.

## 7. CLT-129's check, for other features

- `requirementsModule(…).checkAssets(scope, languageCode, reader?)` answers CLT-129's check with every rule's
  `matched` items (`{ id, key }`). Given a `reader` (a library already read for the language), it lists and counts
  word stones from it instead of reading again.
- CLT-129's HTTP answers (`GET …/check`, `POST …/dry-run`) are unchanged: no `matched` field.

## 8. The CMS screen

- **Language assets** page at `/inventory/requirements/language-assets` (loaded on first visit), linked from the Asset
  requirements page; both links keep the picked `?language=`. The language starts as the header's; `?language=` wins.
- It shows: whether Publish ships the language; the download size ("N assets, about X to download", how many sizes are
  unknown, and the note); one card per visible app (its status, its id, a note when its check couldn't run or its game
  has no list, else a table of rules with the failing items behind a toggle named after the rule, failing item text in
  the language's own direction); and the assets table (key, type, size or "unknown"). A language with no published
  app says so.
- The API client: `CmsApi.requirements.languageAssets(language)`, over HTTP and in the mock (the mock publishes no app,
  so its set is empty and `published` is false).

## 9. Open questions (PIN)

All keep the code's current answer until the person named decides.

| # | Question | Current answer | Who |
|---|---|---|---|
| P1 | Is device-side "download only the listed assets" in the first 2.0 release? | No: the file lists keys, types and sizes only; no download paths, no upload of library files, no existence check | Miguel, parent-app team |
| P2 | How content references count (content documents aren't linked to games) | The set includes every item a live content document of the language points at; each app's check uses its requirements list only | Miguel |
| P3 | Where file sizes come from | Stored whenever a file is stored; older files are "unknown", counted, never guessed; no fill command yet (GCS keeps sizes in its metadata, so one is possible) | Bernhard |
| P4 | The estimate: assets only, or a new device's whole download? | Assets only (packs list their own sizes) | Miguel |
| P5 | Where the check shows while the language Apps tab (CLT-214) and the Publish preview (CLT-220) don't exist | A Language assets page next to the requirements pages | Bernhard |
| P6 | The field's name and shape | Optional `assets`: `{ key, type, size }`, sorted by key | Miguel, parent-app team (CLT-208/210) |
| P7 | FTM's `FeedbackAudios` and `OtherAudios` have no library type | Left out; the estimate's note says so; lang ZIPs keep them | Stakeholders (CLT-124) |
| P8 | The read route | `GET /api/languages/{code}/assets`, anyone signed in | Bernhard |
| P9 | A content reference to one sound of a letter | Counts as the letter (its key); the letter's size covers its picture and all its sounds | Miguel |
| P10 | Sounds (phonemes) have no file | Listed only when a rule asks for them, size 0 | Miguel |

## 10. Known limitations (not requirements)

1. Files stored before this feature have no size until they are stored again; on a long-running CMS the first
   estimates are mostly "unknown".
2. Rolling back to an image older than `0028` and forward again leaves stale sizes for files that image replaced.
3. Each revision stores the asset list in its files' JSON, so the revisions table grows with every publish (retention
   is CLT-220's).
4. Reading the library once per language was timed on one language only (about 21 ms for the route, 25 ms for a
   publish); not measured with many languages.
5. FTM's built-in words rule matches words tagged `ftm`; no word is tagged today, so FTM's sets hold letters only.
6. The React mock answers an empty set.

## 11. Out of scope

The language Apps tab (CLT-214) and its routes (CLT-213); the Publish preview, history and rollback (CLT-220); the old
manifests and publishing code (CLT-223); the developer export layer (CLT-139: it reuses this field); the developer
spec's storage and MCP resource (CLT-131, CLT-159); the parent app's copied contracts (CLT-208/210: they need
`assets` and `$defs/asset`); device-side downloads, uploading library files to the bucket, bucket paths and existence
checks for them (P1); library types for FTM's feedback audio (CLT-124).
