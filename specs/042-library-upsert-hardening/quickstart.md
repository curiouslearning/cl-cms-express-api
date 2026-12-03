# Quickstart: Library MCP upsert: pool headroom and test hardening

Local, with the standalone API and its own Postgres (`env.README.md`, "Local Postgres"): `cp .env.example .env`
(`DATA_SOURCE=postgres`), `npm run db:migrate`, then `npm run dev` with the settings below in `.env`.

1. **The start-up warning** (item 1). Start the API with each pair and read its first log lines:

   | `PG_POOL_MAX` | `MCP_UPSERT_CONCURRENCY` | Start-up |
   |---|---|---|
   | 3 | 1 | One `warn` line, "PG_POOL_MAX leaves one connection for everything else while library imports run", with `"PG_POOL_MAX":3`, `"MCP_UPSERT_CONCURRENCY":1`, `"recommendedPoolMax":4`; then `server listening` |
   | 4 | 1 | No warning; `server listening` |
   | 2 | 1 | `start-up failed`: "MCP_UPSERT_CONCURRENCY=1 needs 2 x 1 = 2 database connections at once, but PG_POOL_MAX is 2 …", as before this feature |
   | 5 | 2 | One warning, with `"recommendedPoolMax":6` |

   With `DATA_SOURCE=mock` there is no pool, so no warning and no check.

2. **The new scenarios.** Each one's name ends in `(CLT-163)`:

   ```sh
   npx jest src/config/__tests__/env src/features/library/__tests__/library.upsert.gate.service \
     src/shared/data/__tests__/batch-writes -t 'CLT-163'
   npx jest --config jest.db.config.ts --runInBand src/shared/data/__tests__/batch-writes \
     src/features/library/__tests__/library.upsert.pool
   ```

   The first runs on the mocks: the warning's 7 tests, the gate's timer, and the unit of work refusing a `try` unit
   behind a `wait` unit. The second runs on Postgres like `test:db`, without its coverage (a few files alone miss the
   80% threshold): the same unit-of-work scenario, and the pool feature with
   "Applies on a three-connection pool run one import transaction at a time, so at most 2 x MCP_UPSERT_CONCURRENCY
   connections".

3. **The small-pool stall** (item 2) is documentation only: `docs/mcp-tools.md`, "The upsert workflow" (the paragraph
   after "One apply at a time, and busy means retry"), and `specs/021-library-mcp-tools/research.md`, R19, "Pool
   trade-off".

4. **Spec drift** (item 5): `specs/021-library-mcp-tools/spec.md`, FR-017 (the sound order), FR-019 (the gate, the
   start-up check and warning, the try-lock) and User Story 4, scenarios 7 to 9.
