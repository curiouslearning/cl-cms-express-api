# Data model: New reference kinds

No table or column changes; no migration.

- `app_content_references.ref_type` (text): now also `syllable` or `sentence`; `target_id` is the syllable's or
  sentence's id.
- Reference kind (`REFERENCE_KINDS`): `grapheme`, `word`, `sound`, `syllable`, `sentence`.
- Public projection (resolved documents, fingerprinted with an empty base):

| Field | Syllable | Sentence |
|---|---|---|
| `type` | `"syllable"` | `"sentence"` |
| `id` | UUID | UUID |
| `text` | the syllable | the sentence |
| `audioUrl` | `<base>/api/public/syllables/<id>/audio` or null | `<base>/api/public/sentences/<id>/audio` or null |
