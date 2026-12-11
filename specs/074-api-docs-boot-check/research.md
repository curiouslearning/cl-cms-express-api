# Research: API docs up to date, and a CI boot check

## R1. Where the boot runs in CI

- **Decision**: in the `gates` job, replacing its `npm run build` step with `bash scripts/ci/boot-check.sh`, which
  builds itself.
- **Rationale**: the issue forbids a new job (minutes are scarce); `gates` already has Node and `npm ci`. Replacing
  the build step keeps one build per run; the image build that follows still uses its own Dockerfile build.
- **Alternatives**: keep `npm run build` and add a `--no-build` flag (two code paths, no gain); a new job (refused).

## R2. How the server is started

- **Decision**: `node dist/server.js` with `NODE_ENV=production`, `DATA_SOURCE=mock`, `AUTH_PROVIDER=mock`,
  `ALLOW_MOCK_AUTH=true`, `MCP_ENABLED=true`, `PORT=$BOOT_CHECK_PORT`, `OBJECT_STORE_DIR=<temp>/objects`,
  `ENV_FILE=<temp>/no.env` (does not exist), `LOG_LEVEL=warn`.
- **Rationale**: matches the image (`NODE_ENV=production`), so the production-only start-up checks (`ALLOW_MOCK_AUTH`,
  `MCP_ENABLED`) run; a missing `ENV_FILE` keeps a developer's `.env` (often `DATA_SOURCE=postgres`) out; the temporary
  uploads folder keeps seeds out of the checkout. The public content folder `data/content` is fixed in code; the mock
  start-up does not write to it.
- **Alternatives**: `npm start` (adds npm's own signal handling between the script and node, so SIGTERM and the exit
  code are less direct).

## R3. Polling and stopping

- **Decision**: `curl -s -o /dev/null -w '%{http_code}' --max-time 2 http://127.0.0.1:<port><path>` every 0.5 s until
  200 or the deadline (`BOOT_CHECK_TIMEOUT_SECONDS`, default 60, measured with `SECONDS`); before each poll check the
  server process is alive (`kill -0`). Then `kill -TERM` and `wait`; any exit code other than 0 fails.
- **Rationale**: `curl` is on every runner; `kill -0` turns an early crash into an immediate failure with the server's
  log; graceful shutdown (`createShutdown`) exits 0, so the exit code proves the drain path too.
- **Alternatives**: `node -e fetch(...)` like the Docker HEALTHCHECK (needs node, which the tests stub as the
  server); `wait-on` (new dependency).

## R4. Tests

- **Decision**: a new `boot-check.service.feature` with stubs: `npm` (records, can fail), `node` (records its args and
  `DATA_SOURCE`, can exit at once or exit non-zero on SIGTERM, otherwise waits), `curl` (records the URL, answers the
  code configured per path, or `000` for the first N calls). Timeouts in failure scenarios are 1 s.
- **Rationale**: the existing CI-script scenarios use the same pattern (`runBash` and stubs on `PATH`); no network or
  real build in `npm test`. The real boot is proven by a local run (quickstart) and later by CI.

## R5. Homes for the unmatched scripts and route

- `register-library`: R-44 (operator catch-up; already traced by TESTSPEC to R-10, R-44). R-44's text names it.
- `backfill-packs`: R-44 for the operation, R-18 for the packs it completes (TESTSPEC traces R-18). R-44 names it.
- `GET /api/publishing/changes`: R-37 (old-model delivery status); R-37's text names the change report.
- `db:seed:ftm`: no id: a local development seeder (refuses non-local and marked databases) that ships no product
  behaviour; the DEVSPEC says so and TESTSPEC already lists it "no PRD requirement".
- No new id is needed.

## R6. OpenAPI preamble facts (from `src/app.ts`)

- General limit (300/IP) skips `/api/previews`, `/api/mcp`, `/api/oauth/register`, `/token`, `/revoke`.
- Auth bucket (10/IP, shared): `POST /api/session`, `POST /api/mcp-tokens`, `POST /api/oauth/authorize`.
- OAuth client bucket: 60/IP (`RATE_LIMIT_OAUTH_MAX`) on register, token and revoke; its 429 is an OAuth error body.
- MCP: 120 POSTs per token owner per minute (`MCP_RATE_MAX`), 30 write tool calls (`MCP_WRITE_RATE_MAX`).
- `/health`, `/health/live`, `/health/ready` and `/api/mcp` are mounted and documented, so they leave "Not in this
  version"; device-facing routes (M4) stay there.
