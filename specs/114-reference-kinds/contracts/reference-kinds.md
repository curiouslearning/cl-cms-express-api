# Contract: New reference kinds (Git Issue #114)

Additive to the schema builder contract of spec 017 (`specs/017-schema-builder/contracts/schema-builder-contract.md`,
merged history, not edited). Consumers that do not use the new kinds see no change.

## 1. Definition (`cms-definition/1`)

A `reference` node's `to` takes one or more of `grapheme`, `word`, `sound`, `syllable`, `sentence` (canonical order;
compiled schemas list kinds in that order). Anything else is `REFERENCE_TYPES_INVALID`.

## 2. Compiled schemas

- Authoring: unchanged shape; `properties.type.enum` and `x-cms-ref` list the allowed kinds.
- Public: a `syllable` kind compiles to `{ "$ref": "#/$defs/cms-syllable" }`, a `sentence` kind to
  `{ "$ref": "#/$defs/cms-sentence" }`; several kinds to an `anyOf`. Reserved definitions are appended in the order
  `cms-grapheme`, `cms-word`, `cms-sound`, `cms-grapheme-sound`, `cms-syllable`, `cms-sentence`; only the ones the
  schema needs. The first four are unchanged.

### 2.1 `cms-syllable` (exact JSON)

```json
{
  "title": "Syllable",
  "description": "A syllable picked in the CMS, resolved when the content was saved: its text and recording. Open: the CMS may add keys; readers ignore unknown keys.",
  "type": "object",
  "required": ["type", "id", "text", "audioUrl"],
  "properties": {
    "type": { "title": "Kind", "enum": ["syllable"] },
    "id": { "title": "Syllable id", "type": "string", "pattern": "^[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{12}$" },
    "text": { "title": "Text", "description": "The syllable, e.g. \"ka\".", "type": "string", "minLength": 1 },
    "audioUrl": { "title": "Recording URL", "description": "Absolute URL of the recording (a CMS public audio link), or null when there is no recording yet. The game plays nothing for null.", "anyOf": [{ "type": "string" }, { "type": "null" }] }
  }
}
```

### 2.2 `cms-sentence` (exact JSON)

As `cms-syllable` with title `Sentence`, description `A sentence picked in the CMS, resolved when the content was
saved: its text and recording. Open: the CMS may add keys; readers ignore unknown keys.`, `type.enum`
`["sentence"]`, id title `Sentence id`, text description `The sentence, e.g. "The cat sat."`.

(Serialized byte for byte in `src/features/apps/__tests__/fixtures/cms-public-defs.json`.)

## 3. Resolution

`{ type: "syllable" | "sentence", id }` is checked in the document's language: missing → `REFERENCE_NOT_FOUND`
(`There is no sentence <id>`), another language → `REFERENCE_WRONG_LANGUAGE`. The resolved document holds
`{ type, id, text, audioUrl }` (data-model.md). Fingerprints, outdated reasons, re-resolve and adoption as for the
other kinds.

## 4. Public audio routes

| Method | Path | Success | Errors |
|---|---|---|---|
| GET | `/api/public/syllables/{syllableId}/audio` | 200 bytes, stored type, strong `ETag`, 304 on `If-None-Match` | 400 non-UUID; 404 unknown or no recording |
| GET | `/api/public/sentences/{sentenceId}/audio` | same | same |

No credential; every response carries `Access-Control-Allow-Origin: *` and `Cache-Control: no-cache` (like
`/api/public/words/{id}/audio`).

## 5. Usages and deletes

`GET /api/syllables/:id/usages`, `GET /api/sentences/:id/usages`: one `Usage` per live content version referencing it
(`references[].type` `syllable` or `sentence`). `DELETE` of a referenced one: 409 `REFERENCED` `{ contentCount }`.
The library detail's `usedBy` and `library_get_asset_usages` list the same documents.

## 6. What the web app needs (later pull request in `cl-cms-react-app`)

- Schema builder: offer `syllable` and `sentence` in a reference field's kinds (`to`), in canonical order.
- Content form: pick from `GET /api/syllables?language=<lang>` and `GET /api/sentences?language=<lang>` (`id`, `text`,
  `hasAudio`; sentences also `gloss`) and write `{ type, id }`; play with the signed-in
  `GET /api/{syllables,sentences}/:id/audio`.
- Outdated references and `REFERENCE_*` errors carry the new `type` values; usages lists show them.
