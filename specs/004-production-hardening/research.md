# Research: Production hardening (004)

## R1. `.env` loading

- **Decision**: `loadEnvFile(path, target = process.env)` reads the file only if it exists, parses it with
  `util.parseEnv` (Node ≥ 21.7) and sets only the keys that are **not** already defined. `server.ts` calls it with
  `process.env.ENV_FILE ?? '.env'` before `loadEnv()`.
- **Rejected**:
  - `node --env-file`: it errors when the file is missing, and `--env-file-if-exists` needs Node 22.9+ plus different
    handling in `tsx watch`.
  - `dotenv`: a new dependency for what the platform already offers.
  - `process.loadEnvFile()`: it writes to `process.env` only, which makes it hard to test without global state.

## R2. Logger

- **Decision**: `createLogger({ level, write = line => process.stdout.write(line + '\n'), now })` returns
  `{ debug, info, warn, error, child(fields) }`. Each call writes `JSON.stringify(redact({ time, level, msg, ...fields }))`.
  - `redact` replaces `crmcp_[0-9a-f]+` with `crmcp_[redacted]` and `/api/previews/<token>` with
    `/api/previews/[redacted]` in every string field, recursively.
  - Errors are serialised as `{ name, message }` (stack only at `debug`).
- **Request logging**: a middleware does three things.
  1. It assigns `reqId` (a valid incoming `X-Request-Id`, else `randomUUID()`) and sets the response header.
  2. On `finish` it logs `request completed`: `info` for < 500, `error` for ≥ 500. The fields are method,
     `req.baseUrl + req.path` (no query), status, ms, user and credential, taken from `currentUser` when auth
     resolved one.
  3. The error handler logs unexpected errors through `req.log` (a child logger with `reqId`).
- **Rejected**: pino or winston (dependencies; what we need is about 60 lines). morgan (text format, no redaction).

## R3. Rate limiting

- **Decision**: `createRateLimiter({ name, windowMs, max, key, now })` is middleware with a fixed window per key,
  backed by a `Map` in its closure, swept lazily when a window expires.
  - It sets `RateLimit-Limit`, `RateLimit-Remaining` and `RateLimit-Reset` (seconds) on every response.
  - Over the limit it sets `Retry-After` and throws `TooManyRequestsError` (429 `TOO_MANY_REQUESTS`).
  - Mounting: `app.use('/api', skip(previews), general)`; `POST /api/session` and `POST /api/mcp-tokens` also get
    `auth`.
- **Rejected**: `express-rate-limit` (a dependency; the same semantics in about 50 lines). Sliding windows (not
  needed for flood protection).

## R4. Health

- **Decision**: `healthModule({ checks: Record<string, () => Promise<void>>, isDraining: () => boolean, timeoutMs })`
  serves:
  - `GET /` and `/live`: liveness, 200 `{ status: 'ok', uptime }`;
  - `GET /ready`: draining → 503 `{ status: 'draining' }`; otherwise it runs every check with a timeout. All ok → 200
    `{ status: 'ready', checks }`; any failure → 503 `{ status: 'not-ready', checks }` with `'failed'`, and the error
    is logged.

  Wired checks: `database` (`db.run(sql\`select 1\`)`) and `objectStore` (`objects.exists('health/probe')`).

## R5. Graceful shutdown

- **Decision**: `createShutdown({ server, close, drain, timeoutMs, exit, setTimer, logger })` returns
  `onSignal(signal)`.
  - First signal: `drain()` (readiness → draining), `server.close(cb)`, `server.closeIdleConnections()`, and a timer
    for `timeoutMs` that calls `exit(1)`. Once closed: `close()` (database), clear the timer, `exit(0)`.
  - Second signal: `exit(1)` at once.
  - Keep-alive: a `Connection: close` header is set on responses while draining.
- **Rationale**: injecting `exit` and the timers makes all three outcomes scenario-testable without killing Jest.

## R6. CORS lists

- Allowed headers: `Authorization, Content-Type, Idempotency-Key, X-Request-Id`, plus `X-Mock-User` when the test
  identity is on.
- Exposed headers: `Location, Retry-After, X-Request-Id, RateLimit-Limit, RateLimit-Remaining, RateLimit-Reset`.
- Methods already included PATCH and PUT, so they are unchanged.

## R7. Container

- **Decision**: a two-stage Dockerfile on `node:22-bookworm-slim`.
  - Build stage: `npm ci`, then `npm run build`.
  - Runtime stage: `npm ci --omit=dev`; copy `dist/` and `drizzle/`; `ENV NODE_ENV=production PORT=3000`; `USER node`;
    `EXPOSE 3000`; `HEALTHCHECK` with a one-line `fetch` of `/health/live`; `CMD ["node", "dist/server.js"]`.
  - `.dockerignore` excludes `node_modules`, `dist`, `coverage`, `data`, `.env*` (except `.env.example`), `.git`,
    `specs` and tests.
- **Note**: there is no Docker daemon here. A scenario checks the file statically (stages, user, omit=dev,
  migrations, healthcheck), and the real build is listed under "Local dev environment needs".
- **Production mock auth**: the image sets `NODE_ENV=production`, so `ALLOW_MOCK_AUTH=true` is required to boot while
  only mock auth exists. This is documented, and B-LATER-2 removes it.

## R8. Env documentation check

- **Decision**: a scenario reads the shape of the Zod env schema (exported `ENV_KEYS`), `.env.example` (active and
  commented `KEY=` lines) and `env.README.md` (the backticked names in its tables). It asserts four things:
  - every read key appears in `.env.example` as an active line;
  - every read key has a README row;
  - every active `.env.example` key is read;
  - every commented ("planned") key is listed in the README's planned table.
