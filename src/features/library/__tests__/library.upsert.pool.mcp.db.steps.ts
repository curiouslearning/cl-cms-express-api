import { bindMcpFeature } from '@test/support/mcp-steps';

// Postgres only (`*.db.steps.ts` runs under `npm run test:db`): the pool, advisory lock and row locks are Postgres behaviour.
bindMcpFeature(__dirname, 'library.upsert.pool.mcp.db.feature');
