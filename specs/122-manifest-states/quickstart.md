# Quickstart: Manifest states (#122)

Locally with `npm run dev` (mock data, a session as an editor):

1. `GET /api/game-manifests`: every language manifest made at start-up is `"state": "production"`.
2. `POST /api/game-manifests` `{ "purpose": "study", "langCode": "en", "name": "Pilot A" }`: `"state": "development"`.
3. Add a game (`POST /api/game-manifests/<id>/entries`), then `POST /api/game-manifests/<id>/promotion` `{}`:
   `"state": "qa"`; the content store holds `static/qa/manifests/<id>.json` and `static/qa/index.json`.
4. `PATCH /api/game-manifests/<id>` `{ "name": "x" }`: 409 `MANIFEST_IN_QA`.
5. `POST /api/game-manifests/<id>/demotion` `{}`: `"state": "development"`; the QA file is gone.
6. With a bearer token, step 3's promotion is 403.

Tests: `npx jest --maxWorkers=2 src/features/game-manifests src/features/revisions src/features/v2-publish`.
