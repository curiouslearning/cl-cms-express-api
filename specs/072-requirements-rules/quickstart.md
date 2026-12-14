# Quickstart: trying #72

On a local CMS: the API (port 5713) runs this branch on the dev database, and the web app serves
http://localhost:5712. Sign in as an admin, then open these addresses in the same browser.

## The scope check (after T002)

| Address | Before | After |
|---|---|---|
| `/api/requirements/nope` | 404 `No requirements for engine "nope"` | 404 `Unknown engine "nope"` |
| `/api/requirements/nope/versions/1` | 404 `No version 1 for engine "nope"` | 404 `Unknown engine "nope"` |
| `/api/requirements/ftm/cores/nope` | 404 `No requirements for book "nope" of engine "ftm"` | 404 `Unknown book "nope" for engine "ftm"` |
| `/api/requirements/ftm` | FTM's list in force | the same |

Activating goes through a POST (the Asset requirements page's Activate button, or an HTTP client); the scenarios
cover it.

## The tests (after T001 and T003)

In the gate container (`env.README.md`, "Local Postgres"):

```bash
npm test -- src/features/requirements                # in-memory stores
npm run test:db -- src/features/requirements         # Postgres, in a throwaway database
```

## The texts (after T004 and T005)

- The Language assets page shows the same set as before, for any language.
- Through MCP, `tools/list` shows `language_apps_set_state` saying a removed app stays in the list.
