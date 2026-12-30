# Contract: what the worklist answers from slice 3 on

`GET /api/languages/{code}/worklist` keeps its query and everything it answered (`specs/173-recording-worklist`), and adds:

```jsonc
"toCreate": [
  // by type, then tag, then longest text; filtered by `type` and `neededBy`, not paged
  { "type": "word", "upTo": 180, "tag": "ftm", "maxTextLength": null,
    "neededBy": [{ "appId": "ftm::en", "title": "Feed The Monster" }] }
]
```

- `upTo`: how many items to create at most; one new item can count for several lines. Never 0. An item
  over a blocking longest text does not count as in the library, unless every matching item must pass.
- `tag`: the tag a word needs to count (words only); null when any item of the type does.
- `maxTextLength`: the longest text, in characters as a reader sees them; null without a limit.
- Creating: `POST /api/words`, `/api/syllables`, `/api/sentences`, `/api/graphemes`, unchanged.

MCP: `recording_worklist_get` answers the same field.
