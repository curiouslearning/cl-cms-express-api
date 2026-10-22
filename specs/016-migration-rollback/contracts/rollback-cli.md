# Contract: schema status and rollback (for `cl-cms-infra-tofu` `deploy-vm.sh`)

Spec 016. Everything below is what the API image guarantees; wiring it into `deploy-vm.sh` and the compose file is
devops'. It extends `specs/015-vm-ready/contracts/vm-stack.md` (the `migrate` service is unchanged).

## Commands (in the image, working directory `/app`)

## Changed in T014: how the script decides `--deployment` (supersedes T010 item 2)

Marked **[T014]** below, matching what devops implemented in `deploy-vm.sh`. Before every rollback the script reads the
`deployment:` line of `node dist/db.js status`, run with the same (new) image, and decides:

| `status` | `deployment:` line | The rollback runs with |
|---|---|---|
| exit 0 | `none` (unmarked) | no `--deployment` |
| exit 0 | equal to `CMS_DEPLOYMENT` (non-empty) | `--deployment <marker>` |
| exit 0 | anything else: another name, missing, or a marker while `CMS_DEPLOYMENT` is empty | **nothing runs**; alert |
| non-zero | | **nothing runs**; alert |

The `deployment:` line is part of this contract (see `status` below).

## Changed in T010 (QA round 1): what devops needs to pick up

Marked **[T010]** below. Against the first version of this contract (commit `696ded9`):

1. **Step 2**: a `migrate` exit 1 does **not** always mean "schema unchanged": the migrations commit first, then
   `CMS_DEPLOYMENT` marks the database, and a failed mark exits 1 with the schema already forward. On any `migrate`
   failure, run the idempotent `rollback --to "$prev_head"` (exit 0 whether or not anything was applied).
2. ~~**Step 4b** (and the new step 2b): pass `--deployment "$CMS_DEPLOYMENT"` only when `CMS_DEPLOYMENT` is set; an
   unmarked database refuses `--deployment` (exit 5).~~ Superseded by **[T014]** above: decide from the `deployment:`
   line of `status`.
3. **Re-running a deploy** after a failure that needed a human (rollback exit 3 or 4, or a failure left unhandled)
   records the already-forward head as `prev_head`: that run can no longer roll back to the schema before the first
   attempt. Keep the first attempt's `prev_head` (the script's log, or ask the human), and pass it explicitly.
4. Exit 4 now also prints the manual steps on **stdout** (one per line); stderr stays one line (T006).
5. `migrate` and `rollback` take the same advisory lock: one started while the other runs waits for it (T009).
6. A malformed down file met at rollback time is exit 1 (`failed`, nothing changed); `npm test` rejects such files, so
   it means a hand-edited image (T011).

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
- **[T014]** `deployment:` is stable for scripts too: exactly one line `deployment: <marker>` (the name in
  `cms_deployment.marker`, printed as stored) or `deployment: none` (unmarked, or no marker table). Read it with
  `sed -n 's/^deployment: //p'`. **[T015]** `CMS_DEPLOYMENT` must be a safe token, `^[a-z][a-z0-9-]{0,31}$`, and never
  `none`: the API refuses anything else at start-up (exit 1, naming `CMS_DEPLOYMENT`), `migrate` refuses it before
  running any migration (exit 1, "nothing was migrated"), and nothing can mark a database with it. So the marker is
  always one plain token, and `none` always means unmarked.
- The lines `head:`, `applied:`, `pending:` and `deployment:` come in that order, after the `db:status: done (…)` line.

### `node dist/db.js rollback`

```
node dist/db.js rollback (--to <tag|none> | --steps <n>) [--deployment <name>] [--allow-data-loss] [--dry-run]
```

| Flag | Meaning |
|---|---|
| `--to <tag>` | Roll back every applied migration newer than `<tag>`, newest first; `<tag>` stays applied. `none` rolls back all. Idempotent: when the head already is `<tag>`, nothing changes and the exit code is 0 |
| `--steps <n>` | Roll back the newest `n` applied migrations (developer use; not idempotent; deploy scripts use `--to`) |
| `--deployment <name>` | Required on a marked database, and must equal its marker; refused on an unmarked one. **[T014]** The deploy passes the marker read from the `deployment:` line of `status`, and only when that line equals `CMS_DEPLOYMENT`; it passes no flag when the line is `none` (see "Changed in T014") |
| `--allow-data-loss` | Lets a down drop a guarded table that has rows or a guarded column that has values. Never pass it automatically |
| `--dry-run` | Report the plan and what holds data; change nothing; same exit code as the real run would give |

The whole rollback is one transaction behind an advisory lock (**[T010]** the one `migrate` takes too, so the two never
run at once): either every step and its tracking row are undone, or nothing is. Every refusal (codes 2–6) is decided before any change.

| Exit | Meaning | Schema |
|---|---|---|
| 0 | Done, or nothing to do (head already at the target) | at the target |
| 1 | Failed: database unreachable, a down statement failed, a malformed down file **[T010]**, unexpected error | unchanged |
| 2 | Usage: bad or missing flags, a tag this image does not know, a target that is not applied or newer than the head, `--steps` beyond what is applied | unchanged |
| 3 | Refused: a guarded table or column holds data; the message lists them. Re-run with `--allow-data-loss` only after a human decided | unchanged |
| 4 | Refused: an irreversible migration is in the way (or its down file is missing); stderr names it with the manual steps joined by "; ", and **[T010]** stdout lists the steps one per line | unchanged |
| 5 | Refused: `--deployment` missing or not equal to the marker, or given for an unmarked database | unchanged |
| 6 | Refused: the database has a migration this image does not know; run the rollback with the image that applied it | unchanged |

Output on success: `db:rollback: done (database cms on postgres:5432)` then
`rolled back 0013_session-profile, 0012_apps_schema_fetched_at; head is now 0011_apps` (or
`nothing to roll back: head is already 0011_apps`). On refusal or failure, exactly one line on stderr (a line break in a
reason, such as a driver message, becomes a space):
`db:rollback: refused: <reason>` (3–6), `db:rollback: usage: <reason>` (2), `db:rollback: failed: <reason>` (1).

Other db commands: an unknown command now exits 2 (usage); `migrate`, `seed`, `reset`, `seed:ftm` keep 0 / 1.

## What `deploy-vm.sh` should do

```sh
NEW=<new api image>     # the image being rolled out
# [T014] R. Before every rollback (steps 2b, 4b, re-runs): decide --deployment from status, with the same (new) image.
decide_deployment_flag() {   # sets the array deployment_flag; returns 1 when the rollback must not run
  status=$(<run NEW as the migrate service> node dist/db.js status) || return 1   # status failed: alert
  marker=$(printf '%s\n' "$status" | sed -n 's/^deployment: //p')
  if [ "$marker" = none ]; then deployment_flag=()                                 # unmarked: no flag
  elif [ -n "$CMS_DEPLOYMENT" ] && [ "$marker" = "$CMS_DEPLOYMENT" ]; then deployment_flag=(--deployment "$marker")
  else return 1                                                                    # anything else: alert
  fi
}

# 1. Before migrating, record the schema head WITH THE NEW IMAGE (the previous image may not have `status`).
prev_head=$(<run NEW as the migrate service> node dist/db.js status | sed -n 's/^head: //p')
# unknown or empty → the database is ahead of the new image: stop the deploy, change nothing.

# 2. Migrate. [T010] Non-zero is NOT always "schema unchanged": the migrations commit, then CMS_DEPLOYMENT marks the
#    database, and a failed mark exits 1 with the schema forward. So on any failure:
<run NEW as the migrate service> node dist/db.js migrate || {
#    2b. [T010] Undo whatever was applied (idempotent: exit 0 also when nothing was), keep the old image, stop.
  decide_deployment_flag || { alert "no rollback: status failed or the marker is not CMS_DEPLOYMENT"; exit 1; }   # [T014]
  <run NEW as the migrate service> node dist/db.js rollback --to "$prev_head" "${deployment_flag[@]}"
  # Then alert; a non-zero rollback exit is handled as in step 4c.
}

# 3. Switch api to the new pins; smoke test.

# 4. Smoke test failed:
#    a. Switch api back to the previous pins first (stops the new image writing into the new schema; the previous
#       image runs on the new schema because migrations are expand-only, see docs/migrations.md).
#    b. Roll the schema back WITH THE NEW IMAGE (it carries the downs; the previous image refuses with 6):
#    [T014] Decide --deployment from status (step R); status failing or a foreign marker: run nothing, alert.
decide_deployment_flag || { alert "no rollback: status failed or the marker is not CMS_DEPLOYMENT"; exit 1; }
<run NEW as the migrate service> node dist/db.js rollback --to "$prev_head" "${deployment_flag[@]}"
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

**[T010] Re-running a deploy after a human-needed failure.** Step 1 records the database's head *now*. After a rollback
that exited 3 or 4 (schema left forward on purpose), or any failure nobody rolled back, the head is already the new
release's, so a re-run records that forward head as `prev_head`, and its step 4b can only return to it, not to the
schema before the first attempt. To roll back past it, use the first attempt's `prev_head` (log it in step 1), with a
human's decision, and a dry run first:

```sh
decide_deployment_flag &&   # [T014] step R
<run NEW as the migrate service> node dist/db.js rollback --to "<first attempt's prev_head>" "${deployment_flag[@]}" --dry-run
```

## Manual use on the VM

```sh
docker compose run --rm migrate node dist/db.js status
docker compose run --rm migrate node dist/db.js rollback --to 0012_apps_schema_fetched_at --deployment test --dry-run
docker compose run --rm migrate node dist/db.js rollback --to 0012_apps_schema_fetched_at --deployment test
```

When to roll the schema back versus fix forward, and the backup fallback: `docs/migrations.md` ("Runbook").
