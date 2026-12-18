# Quickstart: trying #71

Most of these are failure paths (a database or a clean-up failing at one exact moment, two people writing in the same
instant), so they are tried by the scenarios, not by hand. Nothing here deletes data on the dev database.

## The scenarios

From the #71 worktree, in `node:22-bookworm-slim` as the gates run:

```bash
npx jest src/features/revisions src/features/users src/features/languages src/features/content-items/__tests__/content-items.delete src/features/apps src/shared/http/__tests__/contract
```

and the same features on a throwaway Postgres with `npm run test:db` (the apps repository contract and the API
scenarios run there too).

| After | Scenario that failed before |
|---|---|
| T001 | A removal whose clean-up fails still removes the user and reports the failure |
| T002 | A forced delete answers what the service reports |
| T003 | An empty change answers the language and asks for no rebuild |
| T004 | A publish whose revision can't be recorded says its files are live (and the three outcomes of the fallback) |
| T005 | An app change refused at the write keeps no new version (contract, mock and Postgres) |
| T006 | A refused PATCH of a document the previous release edited adds no version |

## By hand on the dev API (after T003)

Safe: an empty PATCH writes nothing. Signed in as an editor on the dev API:

1. `GET /api/publishing` and note `rebuild.requestId`.
2. `PATCH /api/languages/en` with `{}`: 200 with English as it was.
3. `GET /api/publishing` again: `rebuild.requestId` is the same. (Before T003 it goes up by one.)
4. `PATCH /api/languages/zz` with `{}`: 404.

The other fixes have nothing safe to try by hand: they need a failure at one exact moment.
