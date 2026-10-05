# Quickstart: verify the removal from a clean state

```bash
rm -rf node_modules
npm ci --foreground-scripts 2>&1 | tee npm-ci.log   # must not contain "node-gyp"
grep -ci node-gyp npm-ci.log                         # 0
npm run typecheck && npm run lint && npm run test:coverage && npm run build

# Built server, no database, spare port
PORT=3917 DATA_SOURCE=mock npm start &
curl -s localhost:3917/health/ready                 # {"status":"ready","checks":{"objectStore":"ok"}}

# Dev server
PORT=3918 DATA_SOURCE=mock npm run dev &
curl -s localhost:3918/health/ready

# Nothing left (outside specs/ history, git, and generated or git-ignored output)
git grep -i learners -- ':!specs'                   # no output
```

## Results

Recorded by T005 on 2026-10-05 (Windows 11, Node 22.23.2, npm bundled with it), at the T003 commit:

- **Before (old dependencies)**: `npm ci --foreground-scripts` printed `better-sqlite3@13.0.3 install` and
  `node-gyp rebuild`. The package declares `"gypfile": false`, but npm still ran `node-gyp rebuild`.
  It only succeeded on this machine because VS 2022 BuildTools are installed here; without them it fails.
- **After**:
  - `rm -rf node_modules && npm ci --foreground-scripts` exited 0 ("added 515 packages"), with 0 lines matching
    `node-gyp` or `gyp info`.
  - The only install scripts left are `@parcel/watcher` (builds only when `npm_config_build_from_source=true`),
    `esbuild` and `unrs-resolver` (prebuilt-binary postinstalls).
- **Gates**: typecheck OK, lint OK, build OK, and test:coverage gave 39 suites and 504 tests passing.
  Coverage: statements 96.9%, branches 88.78%, functions 96.43%, lines 98.12%.
- **Built server** (`node dist/server.js`, `PORT=3917`, no env file): `GET /health/ready` returned 200
  `{"status":"ready","checks":{"objectStore":"ok"}}`.
- **Dev server** (`npm run dev`, `PORT=3919`, with the developer's existing `.env`, which still holds the
  stale `DATABASE_URL` and `MIGRATIONS_DIR` lines, now ignored): same 200 response. `tsx src/server.ts` on 3918
  also returned 200. All processes were stopped afterwards.
- **Search**: `git grep -i learners -- ':!specs'` lists only `CLAUDE.md` (T004, pending the user). Outside git,
  it also finds the developer's git-ignored `.env` and `data/app.db*` (the old SQLite file), which this spec
  does not touch. Stale `coverage/` pages were regenerated away.
