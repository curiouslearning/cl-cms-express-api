# Quickstart: checking Manifests in the API (#121)

How to prove the change works once it is built. Gates and containers as `CLAUDE.md` and `env.README.md` ("Local
Postgres"): the gates run in `node:22-bookworm-slim`, `test:db` on a throwaway `postgres:16`. Never against the local
CMS stack (ports 5710–5714) or the test server.

## 1. Automated

| What | Where | Expected |
|---|---|---|
| Change-over equals today | `game-manifests.adopt.service.feature` | For the fixtures and generated sets of packs and overrides: preview and generated v2 files from manifests equal those from the old builder, byte for byte; second run makes nothing |
| Repository contract | `game-manifests.repository.feature` (mock and Postgres) | Same results, order, conflicts, positions 1…n after every write |
| Rules | `game-manifests.service.feature` | Stories 3 to 6 scenarios: version + 1, stale version refused, pins checked, delete refusal, off entries |
| HTTP | `game-manifests.api.feature` | Every route, role and error code of `contracts/rest-api.md` |
| Publish | `revisions.api.feature` additions | Pinned version shipped, unpinned newer not shipped, `manifests` recorded, rollback leaves manifests, the preview's `rollbackWarning` after a rollback names the apps whose pins differ |
| Apps tab adapters | `language-apps.api.feature`, `language-apps.write.mcp.feature` | Same outputs as before for the same actions; overrides kept in step |
| Previous image | `game-manifests.expand.db.feature` | After manifest edits, the old builder on the overrides gives the same apps, titles and order |
| Migration | `npm run test:db` round-trip | up → down → up of `0036_game-manifests`; down refuses with data |
| Contract | `contract.feature` | OpenAPI matches routes, roles, error codes |
| Samples | `developer-spec.samples.feature` | Passes with no sample change |
| Copy | `copy-plan` scenarios | Both new tables classified as moved |

## 2. By hand, on a copy of real data (before the pull request into `main`)

1. Load a recent copy-export bundle into a throwaway database at the previous head; start the previous image; save
   `GET /api/revisions/preview` and every `GET /api/languages/{code}/apps`.
2. Migrate and start the new image. Check the start-up log: one "language manifest made" line per language.
3. Compare: the preview is identical; every Apps tab list is identical except the added optional fields;
   `GET /api/game-manifests` lists one language manifest per language.
4. Move one pin back a version; the preview shows that one pack change. Publish on a throwaway content folder; the
   language file names the pinned pack.
5. Time `GET /api/revisions/preview` before and after (SC-007).
6. Start the previous image again on the same database: its preview shows the same apps, titles and order, with the
   newest versions (the documented rollback effect).
