# Quickstart: Gameplay data MCP tools

Local, with the standalone API on 5713 and its own Postgres (`env.README.md`, "Local Postgres"): `cp .env.example .env`,
`npm run db:migrate`, `npm run db:seed`, then `npm run dev`. The seed has one schema app, Feed The Monster
(`40000000-0000-4000-8000-000000000001`), with one document, "English – starter levels"
(`50000000-0000-4000-8000-000000000001`).

1. Sign in (mock) and make an `upload` and an `edit` token; each raw `crmcp_...` value is shown once (or use the CMS's
   **MCP & developer tools** page):

   ```sh
   curl -c jar -H 'content-type: application/json' -d '{"role":"admin"}' http://127.0.0.1:5713/api/session
   curl -b jar -H 'content-type: application/json' -d '{"name":"try upload","permission":"upload"}' http://127.0.0.1:5713/api/mcp-tokens
   curl -b jar -H 'content-type: application/json' -d '{"name":"try edit","permission":"edit"}' http://127.0.0.1:5713/api/mcp-tokens
   ```

2. Read (`tools/list` lists 23 tools for the `upload` token, 47 for the `edit` token):

   ```sh
   mcp() { curl -s http://127.0.0.1:5713/api/mcp -H "Authorization: Bearer $1" -H 'Content-Type: application/json' \
     -H 'Accept: application/json, text/event-stream' \
     -d "{\"jsonrpc\":\"2.0\",\"id\":1,\"method\":\"tools/call\",\"params\":{\"name\":\"$2\",\"arguments\":$3}}"; }
   APP=40000000-0000-4000-8000-000000000001; DOC=50000000-0000-4000-8000-000000000001
   mcp crmcp_<upload token> apps_list '{}'
   mcp crmcp_<upload token> apps_get_schema "{\"appId\":\"$APP\"}"
   mcp crmcp_<upload token> app_contents_get "{\"appId\":\"$APP\",\"contentId\":\"$DOC\",\"path\":\"/Levels/0/LevelMeta\"}"
   ```

3. Change one value with the `edit` token: `app_contents_update` with
   `{"appId":"…","contentId":"…","path":"/Levels/0/LevelMeta/LetterGroup","value":5}`. The answer has no data; its
   `version` is new, `basedOnVersionId` the one before. `GET /api/public/contents/<DOC>` serves the change at once. With
   `"value":-1` the answer is `VALIDATION` with REST's message ("Content does not match the schema version 2.1.0
   (revision 1, 1 problem)") and nothing is saved. The API's log has one `mcp tool write` line per call, with `appId`
   and `contentId`.

4. A big document: start the API with `MCP_MAX_RESULT_BYTES=2000`, read the starter document whole: `truncated: true`,
   an `outline` of its 9 keys; then `"path":"/Levels"` (an outline of 3 levels) and `"path":"/Levels/0"` (whole).

5. With the `upload` token, every edit tool is `FORBIDDEN`. Delete what you created with `app_contents_delete`
   (`destructiveHint`): its public URL answers 404.
