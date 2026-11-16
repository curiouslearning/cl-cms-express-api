import type { AuthorizationRequest } from './mcp-oauth.service';
import type { AuthorizeParams } from './mcp-oauth.validation';

const escape = (value: string): string =>
  value.replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c] ?? c);

const STYLE = `
body{margin:0;font-family:system-ui,-apple-system,"Segoe UI",Roboto,sans-serif;background:#f5f6f8;color:#1d2433}
main{max-width:30rem;margin:3rem auto;padding:2rem;background:#fff;border-radius:12px;box-shadow:0 1px 4px rgba(0,0,0,.08)}
h1{font-size:1.35rem;margin:0 0 1rem}p,li{line-height:1.5}ol{padding-left:1.25rem}
label{display:block;font-weight:600;margin:1.25rem 0 .4rem}
input[type=password]{width:100%;box-sizing:border-box;padding:.6rem;font:inherit;border:1px solid #b8bfcc;border-radius:6px}
.error{background:#fdecec;color:#8a1c1c;padding:.75rem;border-radius:6px}
.host{font-family:ui-monospace,monospace;background:#eef1f5;padding:.1rem .35rem;border-radius:4px}
.actions{display:flex;gap:.75rem;margin-top:1.5rem}
button{font:inherit;padding:.6rem 1.2rem;border-radius:6px;border:1px solid #b8bfcc;background:#fff;cursor:pointer}
button[value=allow]{background:#1f5eff;border-color:#1f5eff;color:#fff}
.note{font-size:.9rem;color:#525b6b}
@media (prefers-color-scheme:dark){body{background:#14171c;color:#e6e9ef}main{background:#1d2128}.host{background:#2a2f38}
input[type=password]{background:#14171c;color:#e6e9ef;border-color:#3a414d}button{background:#1d2128;color:#e6e9ef;border-color:#3a414d}
.note{color:#a3abba}.error{background:#4a1f1f;color:#ffd7d7}}
`;

const layout = (title: string, body: string): string =>
  `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">` +
  `<meta name="robots" content="noindex"><title>${escape(title)}</title><style>${STYLE}</style></head>` +
  `<body><main>${body}</main></body></html>`;

/** The Content-Security-Policy of these pages: inline styles only, the form may post here and land on the client. */
export function pageCsp(redirectUri?: string): string {
  const target = redirectUri === undefined ? '' : ` ${new URL(redirectUri).origin}`;
  return `default-src 'none'; style-src 'unsafe-inline'; form-action 'self'${target}; frame-ancestors 'none'; base-uri 'none'`;
}

/** The hidden fields that carry the authorization request through the form (validated again on POST). */
const HIDDEN: readonly (keyof AuthorizeParams)[] = [
  'response_type',
  'client_id',
  'redirect_uri',
  'code_challenge',
  'code_challenge_method',
  'state',
  'scope',
  'resource',
];

/** The page where a member pastes an MCP token to connect an AI client (spec 025). */
export function renderAuthorizePage(request: AuthorizationRequest, params: AuthorizeParams, error?: string): string {
  const client = request.clientName ?? 'An MCP client';
  const host = new URL(request.redirectUri).host;
  const hidden = HIDDEN.flatMap((name) => {
    const value = params[name];
    return value === undefined ? [] : [`<input type="hidden" name="${name}" value="${escape(value)}">`];
  }).join('');
  return layout(
    'Connect to Curious Learning CMS',
    `<h1>Connect ${escape(client)} to the Curious Learning CMS</h1>` +
      (error === undefined ? '' : `<p class="error" role="alert">${escape(error)}</p>`) +
      `<p><strong>${escape(client)}</strong> wants to use the CMS tools on your behalf. After you connect, you go back to ` +
      `<span class="host">${escape(host)}</span>.</p>` +
      `<ol><li>In the CMS, open <a href="/tokens" target="_blank" rel="noopener">MCP &amp; developer tools</a> and create a ` +
      `token (or use one you already have).</li><li>Copy the token (it starts with <code>crmcp_</code>) and paste it below.</li></ol>` +
      `<form method="post" action="/api/oauth/authorize">${hidden}` +
      `<label for="mcp_token">CMS MCP token</label>` +
      `<input id="mcp_token" name="mcp_token" type="password" autocomplete="off" spellcheck="false" placeholder="crmcp_..." autofocus>` +
      `<div class="actions"><button type="submit" name="decision" value="allow">Connect</button>` +
      `<button type="submit" name="decision" value="deny" formnovalidate>Cancel</button></div></form>` +
      `<p class="note">${escape(client)} gets exactly what this token allows (upload or edit). To disconnect it later, revoke ` +
      `the token on the MCP &amp; developer tools page.</p>`,
  );
}

/** An authorization request that cannot be answered with a redirect (unknown client, unregistered return address). */
export function renderErrorPage(message: string): string {
  return layout(
    'Cannot connect',
    `<h1>This connection request cannot be completed</h1><p class="error" role="alert">${escape(message)}</p>` +
      `<p class="note">Close this window and try connecting again from the application. If it keeps happening, ask a CMS ` +
      `admin to check the connector settings.</p>`,
  );
}
