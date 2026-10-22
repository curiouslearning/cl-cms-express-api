# Contract: schema status and rollback (for `cl-cms-infra-tofu` `deploy-vm.sh`)

Spec 016. Everything below is what the API image guarantees; wiring it into `deploy-vm.sh` and the compose file is
devops'. It extends `specs/015-vm-ready/contracts/vm-stack.md` (the `migrate` service is unchanged).

## Commands (in the image, working directory `/app`)

Same environment as the `migrate` service (`DATABASE_URL`, `DATABASE_PASSWORD_FILE` with its secret, `CMS_DEPLOYMENT`).

### `node dist/db.js status`

Read-only. Exit 0, or 1 when the database cannot be reached. Output:

```
db:status: done (database cms on postgres:5432)
head: 0013_session-profile
applied: 14 of 14 known to this image
pending: none
deployment: test
```

- `head:` is stable for scripts: a journal tag, `none` (nothing applied, or no `drizzle` schema yet) or `unknown` (the
  database's newest migration is not in this image: it was migrated by a newer image). Read it with
  `sed -n 's/^head: //p'`.
- `pending:` lists the tags `migrate` would apply, comma-separated, or `none`.
- `deployment:` is the marker (`cms_deployment.marker`) or `none`.

### `node dist/db.js rollback`

```
node dist/db.js rollback (--to <tag|none> | --steps <n>) [--deployment <name>] [--allow-data-loss] [--dry-run]
```

| Flag | Meaning |
|---|---|
| `--to <tag>` | Roll back every applied migration newer than `<tag>`, newest first; `<tag>` stays applied. `none` rolls back all. Idempotent: when the head already is `<tag>`, nothing changes and the exit code is 0 |
| `--steps <n>` | Roll back the newest `n` applied migrations (developer use; not idempotent; deploy scripts use `--to`) |
| `--deployment <name>` | Required on a marked database, and must equal its marker; refused on an unmarked one. The deploy passes `"$CMS_DEPLOYMENT"` |
| `--allow-data-loss` | Lets a down drop a guarded table that has rows or a guarded column that has values. Never pass it automatically |
| `--dry-run` | Report the plan and what holds data; change nothing; same exit code as the real run would give |

The whole rollback is one transaction behind an advisory lock: either every step and its tracking row are undone, or
nothing is. Every refusal (codes 2–6) is decided before any change.

| Exit | Meaning | Schema |
|---|---|---|
| 0 | Done, or nothing to do (head already at the target) | at the target |
| 1 | Failed: database unreachable, a down statement failed, unexpected error | unchanged |
| 2 | Usage: bad or missing flags, a tag this image does not know, a target that is not applied or newer than the head, `--steps` beyond what is applied | unchanged |
| 3 | Refused: a guarded table or column holds data; the message lists them. Re-run with `--allow-data-loss` only after a human decided | unchanged |
| 4 | Refused: an irreversible migration is in the way (or its down file is missing); the message prints its manual steps | unchanged |
| 5 | Refused: `--deployment` missing or not equal to the marker, or given for an unmarked database | unchanged |
| 6 | Refused: the database has a migration this image does not know; run the rollback with the image that applied it | unchanged |

Output on success: `db:rollback: done (database cms on postgres:5432)` then
`rolled back 0013_session-profile, 0012_apps_schema_fetched_at; head is now 0011_apps` (or
`nothing to roll back: head is already 0011_apps`). On refusal or failure, one line on stderr:
`db:rollback: refused: <reason>` (3–6), `db:rollback: usage: <reason>` (2), `db:rollback: failed: <reason>` (1).

Other db commands: an unknown command now exits 2 (usage); `migrate`, `seed`, `reset`, `seed:ftm` keep 0 / 1.

## What `deploy-vm.sh` should do

```sh
NEW=<new api image>     # the image being rolled out
# 1. Before migrating, record the schema head WITH THE NEW IMAGE (the previous image may not have `status`).
prev_head=$(<run NEW as the migrate service> node dist/db.js status | sed -n 's/^head: //p')
# unknown or empty → the database is ahead of the new image: stop the deploy, change nothing.

# 2. Migrate (unchanged). Non-zero → Drizzle's transaction rolled back, schema unchanged: keep the old image, stop.
<run NEW as the migrate service> node dist/db.js migrate

# 3. Switch api to the new pins; smoke test.

# 4. Smoke test failed:
#    a. Switch api back to the previous pins first (stops the new image writing into the new schema; the previous
#       image runs on the new schema because migrations are expand-only, see docs/migrations.md).
#    b. Roll the schema back WITH THE NEW IMAGE (it carries the downs; the previous image refuses with 6):
<run NEW as the migrate service> node dist/db.js rollback --to "$prev_head" --deployment "$CMS_DEPLOYMENT"
#    c. Exit code:
#       0     → previous image + previous schema. Done.
#       3, 4  → schema left forward on purpose (data at risk, or irreversible); the previous image keeps running on it.
#               Alert a human: fix forward, or re-run with --allow-data-loss / follow the manual steps.
#       1, 2, 5, 6 → schema unchanged; alert (1: database problem; 2, 5, 6: a script or image mix-up).
#    Never pass --allow-data-loss from the script.
```

"Run NEW as the migrate service" means the one-off container with the new image tag and the `migrate` service's
environment and secret (for example the stack's image variable set to the new tag for that `docker compose run`); after
step 4a the pins point at the previous image, so the script must select the new tag explicitly.

When `prev_head` equals the head after `migrate` (the release had no migration), step 4b is a no-op (exit 0) and can be
run unconditionally.

## Manual use on the VM

```sh
docker compose run --rm migrate node dist/db.js status
docker compose run --rm migrate node dist/db.js rollback --to 0012_apps_schema_fetched_at --deployment test --dry-run
docker compose run --rm migrate node dist/db.js rollback --to 0012_apps_schema_fetched_at --deployment test
```

When to roll the schema back versus fix forward, and the backup fallback: `docs/migrations.md` ("Runbook").
