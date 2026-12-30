# Contract: the recording worklist

`GET /api/languages/{code}/worklist?type=&neededBy=&limit=&offset=`: signed-in; admin, user, contributor. Reads only.

| Query | Values | Default |
|---|---|---|
| `type` | `grapheme`, `syllable`, `word`, `sentence` | every type |
| `neededBy` | `any` (an item any game needs) or the `appId` of a game in `games` | every item |
| `limit`, `offset` | 1 to 200; 0 or more | 50; 0 |

```jsonc
{
  "languageCode": "en",
  "counts": { "grapheme": 26, "syllable": 0, "word": 3, "sentence": 0 }, // the whole list, whatever the filter
  "games": [
    // each game switched on in the language, in the manifest's order
    { "appId": "ftm::en", "title": "Feed The Monster", "status": "blocking", "message": null, "short": 26, "toRecord": 26, "notInLibrary": 0 }
  ],
  "items": [
    {
      "id": "…", "key": "en.grapheme.a", "type": "grapheme", "text": "a", "gloss": null, "pronunciation": null,
      "neededBy": [{ "appId": "ftm::en", "title": "Feed The Monster" }],
      "pendingDraft": null, // a recording waits for review; null for a letter: its sounds say so
      "sounds": [{ "id": "…", "phoneme": { "id": "…", "label": "a", "ipa": "æ" }, "pendingDraft": false }] // a letter's unrecorded sounds; null for the other types
    }
  ],
  "total": 29, "limit": 50, "offset": 0
}
```

- `status`: the check's (`complete`, `warnings`, `blocking`, `no-requirements`) or `check-failed`, with `message`.
- `short`: how many more items the game's rules ask for that pass; a game needs an item only while its rule is short.
- Errors: 400 malformed code, query, or a `neededBy` that is no game of the language; 401; 403 a reviewer; 404 unknown language.

Uploads (unchanged): `PUT /api/words/{id}/audio`, `/api/syllables/{id}/audio`, `/api/sentences/{id}/audio`,
`/api/graphemes/{id}/sounds/{soundId}/audio`.

MCP: `recording_worklist_get`, `requires: read`, input `{ language, type?, neededBy?, limit?, offset? }`, the same answer.
