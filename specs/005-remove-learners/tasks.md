# Tasks: Remove the learners template and SQLite

**Input**: [spec.md](spec.md), [plan.md](plan.md), [research.md](research.md), [quickstart.md](quickstart.md)

One commit per task (constitution VIII). typecheck, lint and test:coverage pass before each commit.

- [X] T001 [US1, US2, US3] Remove the `learners` feature and SQLite together (plan: task sizing note).
  - **Red first**: scenarios that fail on the old code:
    - readiness lists only `objectStore`;
    - a clean shutdown exits 0 without a close hook;
    - the Dockerfile copies no `drizzle`;
    - the architecture check reports `src/shared/db/schema.ts` re-exporting a feature schema;
    - no locked package relies on npm's implicit `node-gyp` build (new `install.service.feature`).
    - The removed routes are covered by the existing contract test: mounted routes must equal documented ones.
  - **Removals**:
    - `src/features/learners/`, `src/shared/db/`, `drizzle/`, `drizzle.config.ts`;
    - the four packages (`npm uninstall`) and the `db:*` scripts;
    - the `db` dependency of `createApp`/`buildCms`, the learners mount and the readiness `database` check;
    - the startup migration and `close` in `src/server.ts`, and the `close` hook in `src/shared/runtime/shutdown.ts`;
    - `DATABASE_URL` and `MIGRATIONS_DIR` in `src/config/env.ts`;
    - the test harness database (`test/support/test-app.ts`, `api-steps.ts`, error-handling and contract steps);
    - the architecture schema-aggregator exception;
    - the Dockerfile `COPY drizzle` and SQLite notes, and the eslint `drizzle` ignore.
  - **Changes**:
    - the error-handling scenarios POST to `/api/session` instead;
    - `docs/openapi.yaml` goes to 0.4.0;
    - in `.env.example`, `DATABASE_URL` becomes planned (commented out, no value) and `MIGRATIONS_DIR` is removed;
    - `env.README.md` tables updated;
    - `.gitignore` loses `*.db`.
  - **Verification**: a clean `npm ci` with no `node-gyp`, then all gates.
  - **Done.**
    - Red: 6 scenarios failed on the old code (readiness x2, shutdown, container, architecture, install).
    - The install check scans every locked package for a `binding.gyp` without an install script. npm runs
      `node-gyp rebuild` for such a package even when it declares `"gypfile": false`, which a real
      `npm ci --foreground-scripts` showed for `better-sqlite3@13`. It flagged exactly `node_modules/better-sqlite3`.
    - After the removal, `rm -rf node_modules && npm ci --foreground-scripts` exits 0 with no `node-gyp` output.
- [X] T002 [US4] Amend the constitution to v1.2.0 (MINOR):
  - Principle I and VII examples without learners;
  - Principle III API scenarios against fresh mock repositories;
  - Principle V applies once a feature has real tables;
  - the technology table says Drizzle + Postgres (`pg`) arrive with B-LATER-1;
  - Sync Impact Report.
  - **Done.**
    - Why MINOR: Principle V keeps all its rules and is now scoped to "once a feature has tables". It also gains a
      new rule: no dependency may need a native build at install time (enforced by the T001 install check).
    - No template needed changes.
    - `CLAUDE.md` is listed as pending (T004).
- [X] T003 [US4] Docs:
  - README "Adding a feature" around a fictional `widgets` feature;
  - README getting started, operations, scripts and structure without SQLite or Drizzle;
  - `env.README.md` local Postgres options (Laragon, Docker `postgres:16`, portable ZIP; `pg` needs no C++ tools).
- [X] T004 [US4] `CLAUDE.md`: rewrite "Adding a feature" around the `widgets` example and bring commands,
  `test:coverage` and the workflow up to date. Applied 2026-10-06 by the orchestrator on the user's direct
  instruction ("apply the CLAUDE.md text"), using the developer's proposed text unchanged.
- [X] T005 [US1, US2, US3] Verify from a clean state and record the results in `quickstart.md`:
  - `rm -rf node_modules && npm ci` with no `node-gyp`;
  - all gates;
  - built and dev server on a spare port, `/health/ready`;
  - the "learners" search.
  - **Done.** Results are in `quickstart.md`. `plan.md`'s sizing note is corrected: the docs commit's gates did run.

## QA fixes (round 1)

- [X] T006 (QA D1 major, D6) Constitution 1.2.0 → 1.2.1 (PATCH).
  - **Principle II.** Now matches the code: all 9 features with stored data declare their `<X>Record` types next
    to the repository interface in `<feature>.repository.ts`, and public API types in `<feature>.types.ts`. The
    README `widgets` example and the proposed `CLAUDE.md` text already say this.
  - **Principle V.** No longer cites the removed `npm run db:generate`; the script comes back with B-LATER-1.
  - **Sync Impact Report.** README is marked pending at T002, updated by T003; the 1.2.0 bump rationale now names
    the native-build ban.
- [X] T007 (QA D2) Widen the install guard (`install.service.feature`).
  - **Inventory.** Every lockfile entry, not just what is on disk.
  - **What runs code at install time.** A package does if the lockfile says `hasInstallScript`, or if on disk it
    has an `install`/`preinstall`/`postinstall` script or a `binding.gyp`. Such a package must be on a reviewed
    allow-list with a reason, or it is reported. A flagged entry that is not on disk is reported as uninspectable.
    Stale allow-list entries fail too.
  - **Allow-list.**
    - `@parcel/watcher`: builds only with `npm_config_build_from_source=true`.
    - `esbuild`, `unrs-resolver`: their postinstall selects a prebuilt binary.
    - `fsevents`: macOS only and optional. Its install **is** `node-gyp rebuild`, but it is never installed on
      Windows or Linux, and a failed optional build does not fail `npm ci`. The old on-disk check never saw it.
  - **Mutation rows** cover implicit gyp, `prebuild-install || node-gyp rebuild`, a postinstall gyp, an opaque
    preinstall, a locked entry missing from disk, and allow-listed or pure packages.
  - **Red first:** with the T001 rule, 4 of the rows fail.
- [X] T008 (QA D5) Cover what T001 removed (new `no-database.service.feature`, plus a row in `env-docs.feature`).
  - **Removed things stay removed.** `package.json` has none of the four packages and no `db:*` script. The removed
    paths do not exist. The contract has no `/api/learners` path, `learners` tag or `Learner` schema.
  - **Live app, built like the server entry** (`loadEnv` + `appOptionsFromEnv`). `/api/learners` answers 404. With
    leftover `DATABASE_URL`/`MIGRATIONS_DIR` the config drops them and `/health/ready` returns exactly
    `{"status":"ready","checks":{"objectStore":"ok"}}`.
  - **Planned env var.** `DATABASE_URL` is a commented-out planned line and is not read.
  - **Red.** The behaviour already existed (T001), so red came from mutations, all caught:
    - `better-sqlite3` back in `package.json`;
    - a `db:generate` script;
    - `src/shared/db/` recreated;
    - the `learners` tag;
    - a learners path;
    - `DATABASE_URL` read by the env schema;
    - an active `DATABASE_URL` line.
- [X] T009 (QA D3/D4, docs) Correct research.md R3 and plan.md Complexity Tracking row 1.
  - **R3.** Better-sqlite3 was the only package that *always* builds. `@parcel/watcher` has a conditional node-gyp
    fallback, and `fsevents` builds on macOS.
  - **Sizing note and row 1.** T001 *could* have been split; the real coupling is learners ↔
    `src/shared/db` and the migration.
  - No commit is rewritten.
- [X] T010 (orchestrator decision, docs) The "learners" search may match regression-guard tests. Decision: keep
  `src/shared/runtime/__tests__/no-database.service.feature` as it is, because a guard has to name what it guards
  against. spec.md US3.4 and SC-004 now exclude that file. `CLAUDE.md` is still pending T004.
- [X] T011 (QA nits)
  - **`fsevents` reason.** The allow-list now names its real parents: the lockfile lists it as an optional
    dependency of `tsx` and `vite`, not jest-haste-map.
  - **Allow-list limitation.** Entries match by package name only, at any path and version. This is recorded as a
    comment next to the allow-list and in research.md R3.
  - **Constitution report.** The 1.2.0 entry of the Sync Impact Report is restored exactly as written at 1.2.0
    (`ef4c5e1`). Its corrections live only in the 1.2.1 entry.
