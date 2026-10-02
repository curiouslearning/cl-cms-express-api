# Implementation Plan: Production hardening

**Branch**: `004-production-hardening` | **Date**: 2026-10-02 | **Spec**: [spec.md](./spec.md)

## Summary

Make the API operable without new runtime dependencies:
- `.env` loading through `util.parseEnv`;
- a small structured JSON logger with request IDs and redaction;
- liveness and readiness probes with checks and a draining flag;
- an in-memory fixed-window rate limiter;
- a testable graceful-shutdown controller;
- CORS header lists;
- a static-checked Dockerfile, `.dockerignore` and `.gitattributes`;
- a fully annotated `.env.example` plus `env.README.md`, kept honest by a test that compares them with the env
  schema.

Research: [research.md](./research.md).

## Technical Context

**Language/Version**: TypeScript 6 (strict), Node.js ≥ 22.

**Primary Dependencies**: none new. `node:util` `parseEnv`, `node:crypto` and `node:http` cover everything.

**Storage**: unchanged. Readiness pings SQLite (`select 1`) and the object store (`exists`).

**Testing**: Jest + jest-cucumber + supertest, with a capturing logger and injected clocks and timers. The Dockerfile
gets a static scenario.

**Target Platform**: Cloud Run / any container runtime.

**Constraints**: no module-level mutable state; limiter, logger and drain state live in factory closures.

**Scale/Scope**: new modules `src/shared/http/{logging,rate-limit}.ts`, `src/shared/runtime/{env-file,shutdown}.ts` and
`src/features/health/health.{routes,service}.ts` changes, plus `Dockerfile`, `.dockerignore`, `.gitattributes`,
`.env.example` and `env.README.md`.

## Constitution Check

| Principle | Status | Notes |
|---|---|---|
| I. Feature-driven | ✅ | Health stays a feature. Logging, rate limiting, env file and shutdown are cross-cutting infrastructure in `src/shared/` with no business rules |
| II. Strict types | ✅ | No `any`; log records are typed |
| III. BDD | ✅ | Every task has scenarios. The env docs check and the Dockerfile check are scenarios too |
| IV. Validated boundaries | ✅ | New env vars go through `loadEnv()`; `X-Request-Id` is validated; 429 uses the envelope |
| V. Typed persistence | ✅ n/a | |
| VI. Green gate | ✅ | `/health` keeps serving liveness, so "boot and serve /health" still holds |
| VII. Simplicity | ✅ | Zero new dependencies (no pino, express-rate-limit or dotenv) |
| VIII. Atomic commits | ✅ | 9 tasks |

## Project Structure

```text
src/shared/runtime/env-file.ts        # loadEnvFile(path, target) without overriding
src/shared/runtime/shutdown.ts        # createShutdown({ server, drain, close, timeoutMs, exit, timers })
src/shared/http/logging.ts            # createLogger, redact, requestLogger (X-Request-Id)
src/shared/http/rate-limit.ts         # createRateLimiter({ windowMs, max, key, now })
src/features/health/                  # live + ready + alias; ReadinessChecks port
src/config/env.ts                     # LOG_LEVEL, RATE_LIMIT_*, SHUTDOWN_TIMEOUT_MS, ENV_FILE
src/app.ts, src/server.ts             # wiring
Dockerfile, .dockerignore, .gitattributes, .env.example, env.README.md
```

## Complexity Tracking

None. No principle is bent, and no new dependency is added.
