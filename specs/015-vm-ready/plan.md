# Implementation Plan: Ready for the single-VM test stack

**Branch**: `015-vm-ready` | **Spec**: [spec.md](spec.md) | **Contract**: [contracts/vm-stack.md](contracts/vm-stack.md)

## Summary

The image gains a built db CLI (`dist/db.js`, a second Vite SSR entry from `scripts/db.ts`) and the `drizzle/`
migrations, so `node dist/db.js migrate` runs in the production image. The URL target accepts the password from a file
(`DATABASE_PASSWORD_FILE`, the compose-secret pattern) instead of inside `DATABASE_URL`. A committed example env for the
VM layout is validated by a test.

## Decisions

- **Password file over `PG*` variables or `DATABASE_URL_FILE`**: a file keeps the secret out of `docker inspect`
  and the process environment; only the password goes in it, so the stack writes the Secret Manager value as is (no
  URL-encoding by the operator), and `DATABASE_URL` stays a plain, non-secret setting. `PGPASSWORD` would still be an
  environment variable; `DATABASE_URL_FILE` would need the stack to build and encode a URL.
- **No `check-deploy-env.sh` run in the VM stack** (Cloud Run only); the script's key list only learns the new name.
- **CLI entry**: `node dist/db.js <migrate|seed|reset|seed:ftm>`; the guards of spec 013 refuse all but `migrate` on a
  non-local host such as `postgres`.

## Constitution Check

| Principle | Check | Status |
|---|---|---|
| I | Shared infrastructure only (`src/config`, build, Dockerfile) | PASS |
| II | Zod for the new variable; no `any` | PASS |
| III | `container.service.feature`, `env.feature`, `local.service.feature`, `deploy-env`, a VM env feature; red first | PASS |
| IV | Fails fast naming the variable; the password is never echoed | PASS |
| V | No schema change, no new dependency | PASS |
| VI–VIII | Gates at each task commit (T001–T014) | PASS |
