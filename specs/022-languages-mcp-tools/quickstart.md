# Quickstart: Languages MCP tools

Gates (Docker, see `env.README.md` "Local Postgres"):

```sh
docker run -d --name cl-cms-gates-pg -e POSTGRES_USER=cms -e POSTGRES_PASSWORD=cms -e POSTGRES_DB=cms postgres:16
docker run --rm --network container:cl-cms-gates-pg -v "$PWD":/app -w /app \
  -e DATABASE_URL=postgres://cms:cms@localhost:5432/cms node:22-bookworm-slim \
  bash -c 'npm ci && npm run typecheck && npm run lint && npm run test:coverage && npm run build && npm run test:db'
docker rm -f cl-cms-gates-pg
```

Try it with Claude Code against a local API (`npm run dev`, an `edit` token from the CMS "MCP tokens" page):

1. "List the languages I can write into" → `languages_list { status: ["draft", "active"] }`.
2. "Add German (Deutsch), seeded from the template" → `languages_create { code: "de", displayName: "German",
   displayNameNative: "Deutsch", seedFromTemplate: true }` → `seeded.words`, `seeded.sentences`.
3. "Activate German" → `languages_change_status { code: "de", status: "active" }`.
4. "Move it back to setup" / "Retire it" / "Reactivate it" → the other moves.
5. "Move the retired language to setup" → CONFLICT naming `active (Reactivate)`.
6. "Delete English" → CONFLICT "… retire it instead"; "Delete Haitian Creole" (empty) → `{ deleted: true }`.

Each write logs one `mcp tool write` line with `languageCode`.
