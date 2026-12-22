export const TOKEN_PERMISSIONS = ['upload', 'edit'] as const;
/**
 * `upload` acts as a contributor (never above its owner): on REST, what a contributor may do (reads; since Git Issue
 * #83 an upload needs an editor, so an `upload` token no longer uploads packs); on MCP, the read tools and the `upload` tools (reserving engine and book slugs), and no other write tool:
 * library pictures, recordings and text stay editor-only, as on REST (spec 070). `edit` acts as an editor (never above
 * its owner) and also gets the write tools its owner's role allows. Neither reaches a session-only operation: publish,
 * rollback, promote or demote, user and token management, deletes and previews (spec 024, CLT-182, Git Issue #83).
 * PIN P7 (CLT-159): this line used to say that an `edit` token promotes and demotes.
 */
export type TokenPermission = (typeof TOKEN_PERMISSIONS)[number];

export const MCP_TOKEN_PREFIX = 'crmcp_';

/** A token lasts 90 days from its creation and is not renewed; revoke it sooner (decided 11 Dec 2026, Git Issue #70). */
export const TOKEN_LIFETIME_MS = 90 * 24 * 60 * 60 * 1000;

/** Public token shape; never includes the hash. */
export interface McpToken {
  id: string;
  ownerEmail: string;
  name: string;
  permission: TokenPermission;
  last4: string;
  createdAt: string;
  /** When the token stops working (spec 070): 90 days after `createdAt`. */
  expiresAt: string;
}

/** Returned once, at creation: the only time the raw token is visible. */
export interface CreatedMcpToken extends McpToken {
  token: string;
}
