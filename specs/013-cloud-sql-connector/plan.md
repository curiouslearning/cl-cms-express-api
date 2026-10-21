# Implementation Plan: Cloud SQL connector with IAM database authentication

**Branch**: `013-cloud-sql-connector` | **Date**: 2026-10-21 | **Spec**: [spec.md](spec.md)

## Summary

`src/shared/db/client.ts` gains `openDatabase(config, deps)`: a URL target builds the pool as today; a Cloud SQL target
asks a connector port (`getOptions({ instanceConnectionName, authType: 'IAM', ipType })`) for its socket factory and
builds the pool with it, the IAM user and the database. The real `Connector` from `@google-cloud/cloud-sql-connector`
is imported lazily (tests never load it). `src/config/env.ts` reads the Cloud SQL variables when
`CLOUD_SQL_CONNECTION_NAME` is set; the server and the db scripts call `openDatabase`.

## Technical Context

**Primary Dependencies**: existing `pg`, `drizzle-orm`; **new** `@google-cloud/cloud-sql-connector` 1.12.0 (exact)

**Testing**: fake connector at the port: `npm test` checks the options asked for and the lifecycle; `npm run test:db`
returns a TCP stream to the local Postgres from the fake, so a real query proves the wiring.

## Constitution Check

| Principle | Check | Status |
|---|---|---|
| I. Feature-Driven | Shared infrastructure only (`src/shared/db`, `src/config`); no feature changes | PASS |
| II. Strict Types | Config is a discriminated union; connector port typed, no `any` | PASS |
| III. BDD, test-first | `client.service.feature` (new), `client.db.feature`, `env.feature`, `cli.service.feature`, `startup.service.feature`, `env-docs`, `deploy-env`; red first | PASS |
| IV. Validated boundaries | All new variables parsed with Zod, fail fast naming the variable | PASS |
| V. Typed persistence | No schema change; no native build (install check allow-lists protobufjs's warning-only postinstall) | PASS |
| VI. Green build | Gates at each commit | PASS |
| VII. Simplicity | One dependency (Google's supported connector, required by `connector_enforcement=REQUIRED`); lazy import | PASS |
| VIII. Atomic commits | 3 tasks | PASS |

## Complexity Tracking

| Item | Why Needed | Simpler Alternative Rejected Because |
|---|---|---|
| `@google-cloud/cloud-sql-connector` (+ grpc, google-auth-library transitively) | The instance enforces the connector and IAM auth; the connector fetches ephemeral certificates with the runtime service account | The Cloud SQL Auth Proxy as a Cloud Run sidecar adds a container to operate; the built-in `/cloudsql` socket is the Auth Proxy too and IAM auth would need a token as password refreshed by hand |
| `protobufjs` on the install allow-list | Transitive (grpc); its postinstall only prints a version-scheme warning, no compiler | none |
