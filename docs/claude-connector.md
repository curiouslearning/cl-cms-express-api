# Connect Claude to the CMS (custom connector)

The CMS can be added to Claude as a **custom connector**. Once an organization Owner has added it, every member can
connect it with their own **CMS MCP token** and use the CMS tools (languages, library, phonics, the game library, gameplay data, ...) from Claude.
Design and decisions: `specs/025-claude-connector/`.

## The URL to enter

```
https://<cms host>/api/mcp
```

| Environment | URL |
|---|---|
| Test (VM) | `https://<test host>.sslip.io/api/mcp` (the `PUBLIC_API_BASE` of the test stack followed by `/api/mcp`) |
| Production | `https://<production CMS host>/api/mcp` (when production exists: `PUBLIC_API_BASE` + `/api/mcp`) |
| Local (`npm run dev`) | `http://localhost:5713/api/mcp`: Claude's servers cannot reach it; use it with Claude Code or MCP Inspector only |

Claude connects from Anthropic's servers (`160.79.104.0/21`), so the URL must be public HTTPS. The server must have
`MCP_ENABLED=true`.

**Before the first use in a deployed stack**, the reverse proxy must send these paths to the API as well as `/api/*`
(in cl-cms-infra-tofu `stack/Caddyfile`, next to `@api`):

```
@oauth_meta path /.well-known/oauth-protected-resource /.well-known/oauth-protected-resource/* /.well-known/oauth-authorization-server
handle @oauth_meta {
	reverse_proxy api:3000
}
```

Check it: `curl https://<cms host>/.well-known/oauth-authorization-server` must answer JSON (not the CMS web page).

**Deploy requirement: per-IP flood protection for `/api/mcp` belongs at the reverse proxy.** The API does not count
`/api/mcp` in its general per-IP limit (all members' Claude traffic shares Anthropic's addresses), and authenticated
requests are limited per token owner. Requests with bad tokens are answered 429 per IP after `RATE_LIMIT_MAX` refusals
a minute, but every refused request still costs the API one indexed database lookup (research R12). Put a connection
or request rate limit for `/api/mcp` and `/api/oauth/*` on the proxy (Caddy, a load balancer or a WAF) in front of
the API, generous enough for Anthropic's `160.79.104.0/21`, which carries every member's Claude traffic.

## Owner: add the connector (once, for the organization)

1. In Claude, go to **Organization settings > Connectors** (claude.ai/admin-settings/connectors).
2. Click **Add**, then **Custom**. If asked for the type, choose **Web**.
3. **Name**: `Curious Learning CMS`. **Remote MCP server URL**: the URL above. Click **Continue** if shown.
4. Authentication: keep what Claude marks as **Detected**. If you have to choose: **Sign in now** (or **Sign in when
   needed**), and for the OAuth client **Register automatically**. Do not enter a client ID or secret, and do not add
   request headers.
5. Click **Add**. The connector now shows for members under **Customize > Connectors** with the **Custom** label.

## Members: connect

1. In the CMS, open **MCP & developer tools** (`/tokens`) and create a token. Pick **edit** if you edit content, or
   **upload** to upload, reserve engine and book slugs, and read (contributors can only create upload tokens). Copy
   the `crmcp_...` value: it is shown once.
2. In Claude, go to **Customize > Connectors**, find **Curious Learning CMS** (label **Custom**) and click **Connect**.
3. A CMS page opens: "Connect Claude to the Curious Learning CMS". Paste the token and click **Connect**.
4. You are back in Claude, connected. In a chat, turn the connector on from the **+** menu > **Connectors**.

Claude can do exactly what the token allows, and never more than your own role. Each member uses their own token.

## Disconnect or revoke

- **Revoke the token** on the MCP & developer tools page: Claude loses access at its next request. Admins can revoke
  anyone's token there (`scope=all`). Removing a user from the allowlist also cuts their Claude connection.
- Disconnecting in Claude also ends the connection (Claude may revoke its tokens); the CMS token stays valid.
- To reconnect, click **Connect** again and paste a token.

## How it works (for developers)

- `POST /api/mcp` without a token answers `401` with
  `WWW-Authenticate: Bearer realm="cl-cms-mcp", resource_metadata="<base>/.well-known/oauth-protected-resource/api/mcp"`.
- Claude reads that metadata and `/.well-known/oauth-authorization-server`, registers itself
  (`POST /api/oauth/register`, Dynamic Client Registration, public client), opens `/api/oauth/authorize` (PKCE S256)
  and exchanges the code at `POST /api/oauth/token`.
- Access tokens (`crmcpat_...`, 1 hour) and refresh tokens (`crmcprt_...`, 30 days, rotated on every use) are bound to
  the pasted MCP token and only work on `/api/mcp`. Only hashes are stored.
- Allowed redirect URIs: `https://claude.ai/api/mcp/auth_callback`, `https://claude.com/api/mcp/auth_callback`, and
  loopback `http://localhost|127.0.0.1|[::1]` on any port (Claude Code, MCP Inspector).
- Limits: pasting tokens shares the sign-in limit (`RATE_LIMIT_AUTH_MAX` per IP per minute); registration, token and
  revocation calls have `RATE_LIMIT_OAUTH_MAX` (default 60) per IP per minute. All members' Claude traffic comes from
  Anthropic's addresses, so `/api/mcp` and those OAuth calls are not counted by the general per-IP `/api` limit
  (`RATE_LIMIT_MAX`); `/api/mcp` keeps its per-owner limits (`MCP_RATE_MAX`, `MCP_WRITE_RATE_MAX`).
- The sign-in page links to the Tokens page as `/tokens` on its own origin. That works where the CMS web app and the
  API share one origin (the deployed stack, the Vite dev proxy); on a standalone API port the link does not reach the
  web app, and members open **MCP & developer tools** in the CMS themselves.
- Contract: `docs/openapi.yaml` (tag `oauth`) and `specs/025-claude-connector/contracts/oauth-endpoints.md`.

## Troubleshooting

| Symptom | Cause and fix |
|---|---|
| Claude says it cannot find the authorization server, or the connector shows no sign-in | The `/.well-known/...` paths do not reach the API (proxy, see above), or `MCP_ENABLED=false`. |
| "This connection request cannot be completed" | Claude registered with a different callback, or the connector was added before an update. Remove the connector and add it again. |
| "That token isn't valid" | The token was revoked, mistyped, or its owner is no longer on the allowlist. Create a new token. |
| Claude was connected and now gets errors | The token was revoked or the owner removed. Connect again with a new token. |
| `429` | Too many attempts from one address; wait a minute. |
