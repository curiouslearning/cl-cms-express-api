# Quickstart: MCP read-only publish status

1. `npx jest src/features/revisions/__tests__/revisions.mcp.api.steps.ts src/features/mcp/__tests__/mcp.contract.steps.ts`
   — the tool's scenarios and the catalogue/guard contract pass.
2. Locally (`npm run dev`, an MCP token from the web app): `tools/call` `revisions_get_status` `{}` answers the live
   revision and the preview; compare with `GET /api/revisions/live` and `GET /api/revisions/preview`. No email appears.
3. `npm run test:db` (Postgres) runs the same scenarios against a database before merge.
