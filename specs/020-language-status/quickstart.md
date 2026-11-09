# Quickstart: Language status (CLT-122)

All calls need a signed-in editor (contributors may read). Replace `$API` with the API origin.

1. Create a language (it is a draft): `POST $API/api/languages` `{ "code": "pt", "displayName": "Portuguese", "script": "Latin", "direction": "ltr" }`
2. Seed it from English (only while it is a draft; safe to repeat): `POST $API/api/languages/pt/seed-from-template` -> `{ "words": n, "sentences": m }`
3. Activate it: `POST $API/api/languages/pt/status` `{ "status": "active" }`
4. See labels, pickable states, moves and confirmation texts: `GET $API/api/languages/_states`
5. Pickers ask only for languages in use: `GET $API/api/languages?status=draft,active`
6. Retire it (hidden from pickers, refused for new language manifests, content untouched): `POST $API/api/languages/pt/status` `{ "status": "retired" }`
7. Bring it back: `POST $API/api/languages/pt/status` `{ "status": "active" }`
8. A move that is not allowed answers `409 INVALID_TRANSITION` with `details { from, to, allowed }`.

Every Language carries `status`, `allowedTransitions`, `script`, `direction` and `counts { graphemes, phonemes, words, sentences }`.
Deleting a language that has content is 409 and ends `; retire it instead`.
