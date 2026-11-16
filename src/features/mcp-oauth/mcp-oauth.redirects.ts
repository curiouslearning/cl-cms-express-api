/**
 * The redirect URIs a client may register (research R3): Claude's hosted callback (and the claude.com one Anthropic
 * says it may move to), and loopback `http` URIs on any port (Claude Code, MCP Inspector, local development; RFC 8252
 * §7.3). Nothing else: a registered client can only send codes back to Claude or to the member's own machine.
 */
export const CLAUDE_CALLBACKS: readonly string[] = ['https://claude.ai/api/mcp/auth_callback', 'https://claude.com/api/mcp/auth_callback'];

const LOOPBACK_HOSTS: ReadonlySet<string> = new Set(['localhost', '127.0.0.1', '[::1]']);

const parse = (raw: string): URL | undefined => {
  try {
    return new URL(raw);
  } catch {
    return undefined;
  }
};

const isLoopback = (url: URL): boolean =>
  url.protocol === 'http:' && LOOPBACK_HOSTS.has(url.hostname) && url.username === '' && url.password === '';

/** Whether `raw` may be registered: an exact Claude callback, or a loopback `http` URI without a fragment. */
export function isAllowedRedirectUri(raw: string): boolean {
  if (raw.includes('#')) return false;
  if (CLAUDE_CALLBACKS.includes(raw)) return true;
  const url = parse(raw);
  return url !== undefined && isLoopback(url);
}

/** Loopback URIs compare without their port (RFC 8252 §7.3); every other URI must match exactly. */
export function matchesRegisteredRedirect(registered: readonly string[], requested: string): boolean {
  if (registered.includes(requested)) return true;
  const want = parse(requested);
  if (!want || !isLoopback(want) || requested.includes('#')) return false;
  return registered.some((entry) => {
    const have = parse(entry);
    return (
      have !== undefined &&
      isLoopback(have) &&
      have.hostname === want.hostname &&
      have.pathname === want.pathname &&
      have.search === want.search
    );
  });
}

/** `uri` with `params` added to its query (existing query parameters are kept). */
export function withQuery(uri: string, params: Record<string, string | undefined>): string {
  const url = new URL(uri);
  for (const [name, value] of Object.entries(params)) if (value !== undefined) url.searchParams.set(name, value);
  return url.href;
}
