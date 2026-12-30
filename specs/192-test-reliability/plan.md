# Implementation Plan: The one-off test failures stop

**Branch**: `192-test-reliability` | **Date**: 2026-12-30 | **Spec**: [spec.md](spec.md)

## Summary

`test/support/test-server.ts` is the only file that starts an HTTP server for an Express app in the tests, and the
only one that imports supertest. `createTestContext` uses it for one server per context, started in `ready` and closed
by `dispose()`. The Postgres suite's time limits go up.

## Technical Context

**Language/Version**: TypeScript (strict), Node 22, Express 5
**Storage**: unchanged
**Testing**: Jest + jest-cucumber + supertest 7.3, on mocks (`npm test`) and Postgres (`npm run test:db`)
**Constraints**: test files only; no new dependency; every server closed, so Jest does not hang

## Constitution Check

| Principle | How |
|---|---|
| I. Feature-driven | Test support only; no feature changes |
| II. Strict types | The context exposes its server, not its app, so a bare app cannot be passed to `request` or `as` |
| III. BDD, test-first | New scenarios seen red before the helper binds to 127.0.0.1; API scenarios still use supertest |
| IV, V | Unchanged |
| VI. Green build | Full gates once in Docker at the end, as asked; one host run |
| VII. Simplicity | One small module; no new dependency |
| VIII. Atomic commits | One commit per task |

## Project Structure

```
test/support/test-server.ts                              # start, stop, request, withTestServer
test/support/__tests__/test-server.service.{feature,steps.ts}
test/support/test-app.ts                                 # ctx.server; dispose() returns a promise
test/support/{api,mcp,mcp-http}-steps.ts, src/**/__tests__/  # moved to the helper
jest.db.config.ts, test/support/database.ts              # 60 s and 30 s
docs/specs/TESTSPEC.md, docs/specs/changes/192-testspec*.md
```

## Complexity Tracking

None.
