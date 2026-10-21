# Tasks: Ready for the single-VM test stack

**Input**: [spec.md](spec.md), [plan.md](plan.md), [contracts/vm-stack.md](contracts/vm-stack.md)

One commit per task; typecheck, lint, test:coverage, build and test:db pass before each.

- [X] T001 [US1] Ship the migrations and a built db CLI in the production image.
  - **Red first**: `container.service.feature`: Vite builds `server` and `db` entries; the runtime stage copies `dist`
    and `drizzle` from the build stage and only the package manifests from the repository; the build stage copies
    `scripts/db.ts` and `drizzle`. `local.service.feature`: `postgres://cms:pw@postgres:5432/cms` is not local.
  - **Change**: `vite.config.ts`, `Dockerfile`; README / `docs/deploy.md` name the command. Verified by running the
    built `node dist/db.js migrate` against a scratch local database, and `node dist/db.js seed` against host
    `postgres` being refused.

- [ ] T002 [US3] Read the database password from `DATABASE_PASSWORD_FILE`.
  - **Red first**: `env.feature`: the file's password (trailing newline dropped, special characters kept) reaches the
    URL settings; a missing or empty file, a URL that already has a password, and the file with
    `CLOUD_SQL_CONNECTION_NAME` are refused, naming the variable and never the password; `loadDatabaseConfig` (db
    scripts) reads it too. `env-docs`, `deploy-env` lists stay in step.
  - **Change**: `src/config/env.ts`, `.env.example`, `env.README.md`, `check-deploy-env.sh` `allowed_keys`.

- [ ] T003 [US2] A committed example env for the VM layout, validated.
  - **Red first**: `vm-env.service.feature`: `deploy/test-vm.env.example` has only `KEY=value` lines and comments, only
    variables the API reads, no secret values, and loads through `loadEnv` with the values of the layout.
    `cors-and-security.api.feature`: without `CORS_ORIGINS`, a same-origin sign-in POST (its own `Origin`) succeeds.
  - **Add**: `deploy/test-vm.env.example`; `docs/deploy.md` "Single VM (test)".
