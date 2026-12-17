# Quickstart: validating the MCP admin tools (#113)

1. `npm test -- src/features/mcp src/features/apps/__tests__/apps.admin.mcp src/features/requirements/__tests__/requirements.write.mcp`
   — the admin level, the eleven tools' scenarios, the authorization matrix and the contract guard (67 tools).
2. `npm run test:db` — the same MCP scenarios on Postgres.
3. By hand (optional, local stack only): create an `edit` token as an admin in the web app, connect an MCP client,
   `tools/list` shows `apps_create` … `requirements_activate`; with a user's `edit` token they are absent and a call
   answers `FORBIDDEN`. See [contracts/mcp-admin-tools.md](contracts/mcp-admin-tools.md).
