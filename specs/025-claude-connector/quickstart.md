# Quickstart: try the connector flow locally

1. Run the API (mock data, mock sign-in) on port 5713, e.g. from the repository root:

   ```sh
   docker run --rm -d --name cl-cms-claude-connector-api -u "$(id -u):$(id -g)" -e HOME=/tmp \
     -v "$PWD":/app -w /app -p 127.0.0.1:5713:5713 \
     -e DATA_SOURCE=mock -e AUTH_PROVIDER=mock -e PORT=5713 \
     node:22-bookworm-slim npm run dev
   ```

2. Discovery: `curl -s localhost:5713/.well-known/oauth-protected-resource/api/mcp` and
   `curl -s localhost:5713/.well-known/oauth-authorization-server`.
3. Register a client:
   `curl -s localhost:5713/api/oauth/register -H 'content-type: application/json' -d '{"client_name":"Claude","redirect_uris":["https://claude.ai/api/mcp/auth_callback"]}'`.
4. Open in a browser (PKCE challenge of the verifier `dBjftJeZ4CVP-mB92K27uhbUJU1p1r_wW1gFWFOEjXk`):
   `http://localhost:5713/api/oauth/authorize?response_type=code&client_id=<client_id>&redirect_uri=https%3A%2F%2Fclaude.ai%2Fapi%2Fmcp%2Fauth_callback&code_challenge=E9Melhoa2OwvFrEMTJguCHaoeK1t8URWbuGJSstw-cM&code_challenge_method=S256&state=demo&resource=http%3A%2F%2Flocalhost%3A5713%2Fapi%2Fmcp`
5. Paste an MCP token (create one on the CMS Tokens page, or `POST /api/mcp-tokens` with a session) and click
   **Connect**; the browser goes to `https://claude.ai/api/mcp/auth_callback?code=...` (it will not load there locally:
   copy `code` from the address bar).
6. Exchange: `curl -s localhost:5713/api/oauth/token -d grant_type=authorization_code -d code=<code> -d client_id=<client_id> -d redirect_uri=https://claude.ai/api/mcp/auth_callback -d code_verifier=<verifier>`.
7. Call MCP: `curl -s localhost:5713/api/mcp -H "authorization: Bearer <access_token>" -H 'content-type: application/json' -H 'accept: application/json, text/event-stream' -d '{"jsonrpc":"2.0","id":1,"method":"tools/list"}'`.
