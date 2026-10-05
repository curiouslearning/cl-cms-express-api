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
- [ ] T004 [US4] `CLAUDE.md`: rewrite "Adding a feature" around the `widgets` example and bring commands,
  `test:coverage` and the workflow up to date. **Blocked for the agent**: needs the user's own go-ahead (plan,
  Complexity Tracking). The proposed text is in the report.
- [X] T005 [US1, US2, US3] Verify from a clean state and record the results in `quickstart.md`:
  - `rm -rf node_modules && npm ci` with no `node-gyp`;
  - all gates;
  - built and dev server on a spare port, `/health/ready`;
  - the "learners" search.
  - **Done.** Results are in `quickstart.md`. `plan.md`'s sizing note is corrected: the docs commit's gates did run.
