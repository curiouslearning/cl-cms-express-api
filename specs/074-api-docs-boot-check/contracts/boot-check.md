# Contract: `scripts/ci/boot-check.sh`

```
bash scripts/ci/boot-check.sh
```

Run from the repository root after `npm ci`. Takes no arguments (any argument: usage error, exit 1).

| Setting | Default | Meaning |
|---|---|---|
| `BOOT_CHECK_PORT` | `5719` | Port the server listens on (`127.0.0.1`) |
| `BOOT_CHECK_TIMEOUT_SECONDS` | `60` | Time limit for both health paths together |

Both must be positive integers, otherwise it fails before building.

Steps: `npm run build`; start `node dist/server.js` (environment in research R2); poll `/health/live`, then
`/health/ready`, until each answers 200; `kill -TERM`; wait for exit.

| Outcome | Exit | Message on stderr (prefix `error: `) |
|---|---|---|
| Both paths 200, server exits 0 on SIGTERM | 0 | none; stdout ends with `boot check passed` |
| Build fails | non-zero | npm's own output; the server is never started |
| Server exits before answering | 1 | `the server exited before /health/… answered 200`, then its output |
| A path is not 200 by the deadline | 1 | `/health/… did not answer 200 within <n>s (last status <code>)`, then the server's output |
| Server's exit code after SIGTERM is not 0 | 1 | `the server did not shut down cleanly (exit <code>)` |

Always: no server process and no temporary files remain.
