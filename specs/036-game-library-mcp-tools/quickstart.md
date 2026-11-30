# Quickstart: Game library MCP tools

Local, with the standalone API on 5713 and its own Postgres (`env.README.md`, "Local Postgres"): `cp .env.example .env`,
`npm run db:migrate`, `npm run db:seed`, then `npm run dev`.

1. Sign in (mock) and make an `upload` and an `edit` token; each raw `crmcp_...` value is shown once (or use the CMS's
   **MCP & developer tools** page):

   ```sh
   curl -c jar -H 'content-type: application/json' -d '{"role":"admin"}' http://127.0.0.1:5713/api/session
   curl -b jar -H 'content-type: application/json' -d '{"name":"try upload","permission":"upload"}' http://127.0.0.1:5713/api/mcp-tokens
   curl -b jar -H 'content-type: application/json' -d '{"name":"try edit","permission":"edit"}' http://127.0.0.1:5713/api/mcp-tokens
   ```

2. Call a tool (`tools/list` lists them: 19 for the `upload` token, 38 for the `edit` token):

   ```sh
   mcp() { curl -s http://127.0.0.1:5713/api/mcp -H "Authorization: Bearer $1" -H 'Content-Type: application/json' \
     -H 'Accept: application/json, text/event-stream' \
     -d "{\"jsonrpc\":\"2.0\",\"id\":1,\"method\":\"tools/call\",\"params\":{\"name\":\"$2\",\"arguments\":$3}}"; }
   mcp crmcp_<upload token> engines_list '{}'
   mcp crmcp_<upload token> content_items_list '{"language":"en"}'
   mcp crmcp_<upload token> requirements_check '{"engineSlug":"ftm","language":"en"}'
   ```

   Expect the two engines, the English versions with `newest` and `inLiveRevision`, and FTM English's check.

3. Reserve a slug (permanent: use a throwaway database): `mcp crmcp_<upload token> engine_slugs_create
   '{"slug":"letter-match","confirmed":true}'`; again, `CONFLICT`; without `confirmed`, `VALIDATION`.

4. With the `edit` token: `engines_update '{"slug":"ftm","cacheable":false}'`, then `content_items_update_notes
   '{"id":"c0000000-0000-4000-8000-000000000006","versionNotes":"Checked"}'`. With the `upload` token both are
   `FORBIDDEN`. The API's log shows one `mcp tool write` line per call, with `engineSlug` or `contentItemId`.

5. Publish English (`curl -b jar -X POST http://127.0.0.1:5713/api/revisions`, once a language publishes an app, as in
   spec 033's quickstart), upload a newer English pack (`docs/mcp-tools.md`, "Upload a game pack (REST, not a tool)"),
   and list English again: the new version is `newest` and not `inLiveRevision`; the published one is the other way
   round.
