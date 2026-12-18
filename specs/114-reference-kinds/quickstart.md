# Quickstart: New reference kinds

1. Create a schema app whose definition has `{ "type": "reference", "to": ["syllable", "sentence"] }`.
2. `POST /api/sentences { languageCode: "en", text: "A cat." }`, upload a recording to `/api/sentences/:id/audio`.
3. Save a gameplay document with `{ "type": "sentence", "id": "<id>" }`; `GET /api/public/contents/:contentId` shows
   `{ type, id, text, audioUrl }`; `GET <audioUrl>` without credentials plays it.
4. `GET /api/sentences/:id/usages` lists the document; `DELETE /api/sentences/:id` answers 409 `REFERENCED`.
