# Quickstart: spec 036

With the API running (`npm run dev`, `DATA_SOURCE=mock`) and signed in as an editor in a browser session:

1. `GET /api/revisions/preview` — what a publish would change.
2. `POST /api/revisions` — publish (spec 032). Repeat after a change.
3. `GET /api/revisions` — the history; `GET /api/revisions/1` — one revision; as an admin
   `GET /api/revisions/1?include=json`.
4. `POST /api/revisions/1/rollback` — puts revision 1 back as a new revision; `GET /api/revisions/live` shows
   `"rollbackOf": 1`.

Gates: `npm run typecheck`, `npm run lint`, `npm run test:coverage`, `npm run test:db` (env.README.md).
