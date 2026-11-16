-- Down of 0022_mcp_oauth: the Claude connector's OAuth clients, codes and grants (spec 025). Once a member has connected
-- Claude, a rollback past 0022 needs --allow-data-loss; the rows only hold hashes, and every member just connects again
-- (the MCP tokens themselves are untouched).
-- guard: table mcp_oauth_grants
-- guard: table mcp_oauth_codes
-- guard: table mcp_oauth_clients
DROP TABLE "mcp_oauth_grants";
--> statement-breakpoint
DROP TABLE "mcp_oauth_codes";
--> statement-breakpoint
DROP TABLE "mcp_oauth_clients";
