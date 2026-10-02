export const TOKEN_PERMISSIONS = ['upload', 'edit'] as const;
/** `upload` = upload + read-only tools; `edit` = also promote/demote, notes and manifest edits. */
export type TokenPermission = (typeof TOKEN_PERMISSIONS)[number];

export const MCP_TOKEN_PREFIX = 'crmcp_';

/** Public token shape; never includes the hash. */
export interface McpToken {
  id: string;
  ownerEmail: string;
  name: string;
  permission: TokenPermission;
  last4: string;
  createdAt: string;
}

/** Returned once, at creation: the only time the raw token is visible. */
export interface CreatedMcpToken extends McpToken {
  token: string;
}
