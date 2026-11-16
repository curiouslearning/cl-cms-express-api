# Quickstart: try the connector flow locally (Docker)

Checked on 2026-11-13. Mock data and mock sign-in, nothing to install on the host. `$CL_WORKSPACE` is the workspace
root; `$API` is this repository's checkout (or worktree).

1. **A network, the API (port 5713) and the CMS web app (port 5712, `http` mode, proxying `/api` to the API):**

   ```sh
   docker network create cl-claude-connector-net
   docker run -d --name cl-claude-connector-api --network cl-claude-connector-net -u "$(id -u):$(id -g)" -e HOME=/tmp \
     -v "$API":/app -w /app -p 127.0.0.1:5713:5713 \
     -e DATA_SOURCE=mock -e AUTH_PROVIDER=mock -e PORT=5713 -e PUBLIC_API_BASE=http://localhost:5712 \
     node:22-bookworm-slim npm run dev
   docker run -d --name cl-claude-connector-web --network cl-claude-connector-net -e HOME=/tmp \
     -v "$CL_WORKSPACE/cl-cms-react-app":/src:ro -p 127.0.0.1:5712:5712 \
     -e VITE_API_MODE=http -e VITE_API_BASE_URL= -e CMS_API_PROXY_TARGET=http://cl-claude-connector-api:5713 \
     node:22-bookworm-slim bash -c 'mkdir -p /app && cd /src && tar --exclude=node_modules --exclude=.git -cf - . | (cd /app && tar xf -) && cd /app && npm ci --no-audit --no-fund && npx vite --host 0.0.0.0'
   ```

   `$API` needs Linux `node_modules` (`npm ci` in a `node:22-bookworm-slim` container once). The web container copies the
   CMS app and installs it (about a minute); it never writes to the checkout. Ready when `curl -s localhost:5712/`
   answers 200 and `curl -s localhost:5713/health/live` answers. `PUBLIC_API_BASE=http://localhost:5712` makes the API
   name the address the browser uses (through the proxy).

2. **Create a token (Tokens page).** Open `http://localhost:5712`, sign in with the mock role picker as **user**
   (`editor@curiouslearning.org`; the other roles are `admin@curiouslearning.org` and
   `contributor@curiouslearning.org`), open **MCP & developer tools** (`http://localhost:5712/tokens`), create a token
   named `Claude` with permission **edit**, and copy the `crmcp_...` value shown once.

3. **Register a client** (what Claude does when a member clicks Connect):

   ```sh
   curl -s localhost:5712/api/oauth/register -H 'content-type: application/json' \
     -d '{"client_name":"Claude","redirect_uris":["https://claude.ai/api/mcp/auth_callback"]}'
   ```

   Keep `client_id`.

4. **The authorize page** (what Claude opens in the browser), with the PKCE verifier
   `dBjftJeZ4CVP-mB92K27uhbUJU1p1r_wW1gFWFOEjXk` (its S256 challenge is in the URL):

   ```
   http://localhost:5712/api/oauth/authorize?response_type=code&client_id=<client_id>&redirect_uri=https%3A%2F%2Fclaude.ai%2Fapi%2Fmcp%2Fauth_callback&code_challenge=E9Melhoa2OwvFrEMTJguCHaoeK1t8URWbuGJSstw-cM&code_challenge_method=S256&state=demo&resource=http%3A%2F%2Flocalhost%3A5712%2Fapi%2Fmcp
   ```

   It shows "Connect Claude to the Curious Learning CMS", the return host `claude.ai`, a link to the Tokens page, the
   token field and **Connect** / **Cancel**. A wrong token shows the page again with "That token isn't valid".

5. **Connect.** Paste the token and click **Connect**: the browser goes to
   `https://claude.ai/api/mcp/auth_callback?code=crmcpac_...&state=demo&iss=http%3A%2F%2Flocalhost%3A5712` (claude.ai
   cannot finish it locally; copy `code` from the address bar).

6. **Exchange and call MCP:**

   ```sh
   curl -s localhost:5712/api/oauth/token -d grant_type=authorization_code -d code=<code> -d client_id=<client_id> \
     -d redirect_uri=https://claude.ai/api/mcp/auth_callback -d code_verifier=dBjftJeZ4CVP-mB92K27uhbUJU1p1r_wW1gFWFOEjXk
   curl -s localhost:5712/api/mcp -H "authorization: Bearer <access_token>" -H 'content-type: application/json' \
     -H 'accept: application/json, text/event-stream' -d '{"jsonrpc":"2.0","id":1,"method":"tools/list"}'
   ```

7. **Clean up:** `docker rm -f cl-claude-connector-web cl-claude-connector-api && docker network rm cl-claude-connector-net`.
