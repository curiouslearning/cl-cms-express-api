# Research: Remove the learners template and SQLite

## R1. Drizzle: keep the packages or not?

- **Decision**: remove `drizzle-orm`, `drizzle-kit`, `drizzle.config.ts`, `drizzle/` and the `db:generate`,
  `db:migrate` and `db:studio` scripts now. Drizzle stays the project's chosen ORM (constitution Principle V). It
  comes back with B-LATER-1, configured for Postgres (`dialect: 'postgresql'`, driver `pg`), together with the first
  real `*.schema.ts`.
- **Rationale**: after learners goes, the only import of `drizzle-orm` would be the readiness `select 1`, which itself
  goes with the database. An installed but unused ORM, a `drizzle.config.ts` pointing at a schema that does not
  exist, and `db:*` scripts that fail are dead code (Principle VII, YAGNI). Re-adding two dev-time packages later
  costs one `npm install`. Keeping them would not lock the version either: B-LATER-1 picks the current
  Drizzle release for Postgres anyway.
- **Alternatives considered**: (a) keep both packages and point `drizzle.config.ts` at a future Postgres URL: rejected,
  the config would reference no schema and `db:generate` would fail; (b) keep only `drizzle-kit`: same objection.
- **Constitution**: Principle V is reworded to apply "once a feature has real tables", the schema aggregator rule
  moves with it, and the technology table says Drizzle + Postgres (`pg`) arrive with B-LATER-1. MINOR bump (1.1.0 →
  1.2.0): guidance materially changed, no principle removed.

## R2. Readiness and shutdown without a database

- **Decision**: readiness checks `objectStore` only; the shutdown controller's `close` hook is removed.
- **Rationale**: both existed only for the SQLite handle. A `database: ok` that checks nothing would mislead the load
  balancer. The health service already takes a map of named checks, so B-LATER-1 adds `database` without changing
  the shape of the response.

## R3. Install without native builds

- **Finding (corrected by T009)**: `better-sqlite3@13` has no install script but ships a `binding.gyp`, so npm runs
  `node-gyp rebuild` for it (even with `"gypfile": false`). It was the only package that **always** builds on
  Windows. It was not the only one with a node-gyp path. Two others remain, and the T007 allow-list records both:
  - `@parcel/watcher` (from jest) has a conditional fallback. Its install script calls `node-gyp rebuild` when
    `npm_config_build_from_source=true`.
  - `fsevents` (macOS only, an optional dependency of `tsx` and `vite`) installs with `node-gyp rebuild`.
- **Allow-list limitation (T011)**: the install check (`install.service.steps.ts`) matches allow-list entries by
  package name only, at any install path and any version. A later version, or a second nested copy, that adds a
  native build would pass unreviewed. Re-review an entry whenever its package is upgraded.
- After the removal, `npm ci --foreground-scripts` shows no `node-gyp` line on Windows. `npm ls node-gyp` may still
  list it as a tool bundled with npm itself, which is not run. The first draft of this note said better-sqlite3 was
  the only package with a node-gyp fallback; that was wrong.
- **Future driver**: `pg` is pure JavaScript (`pg-native` is optional and not needed), so Postgres needs no C++ tools.

## R4. Local Postgres options (for B-LATER-1)

- **Laragon**: Menu → Tools → Quick add → PostgreSQL.
- **Docker**: `docker run --name cms-pg -e POSTGRES_USER=cms -e POSTGRES_PASSWORD=<local-only> -e POSTGRES_DB=cms -p 5432:5432 -d postgres:16`.
- **Portable ZIP**: the EDB Windows binaries ZIP, `initdb` + `pg_ctl start`, no installer.

## R5. Replacing `/api/learners` in the error-handling scenarios

- **Decision**: use `POST /api/session` (public, JSON). `express.json()` runs before every router, so a malformed
  body, an oversize body and an unsupported charset are rejected before the route, exactly as with learners.
