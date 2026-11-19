# Quickstart: language app list (spec 029, CLT-206)

All commands from the worktree, gates in the `node:22-bookworm-slim` container as `CLAUDE.md` / `env.README.md`
describe.

## Gates per task

```bash
npm run typecheck
npm run lint
npm run test:coverage   # >= 80 %
npm run test:db         # T001, T002 and later (migrations, repository contract, API on Postgres)
```

## Generate the migrations

```bash
npm run db:generate -- --name engine_cacheable            # T001 -> drizzle/0024_engine_cacheable.sql
npm run db:generate -- --name language_app_overrides      # T002 -> drizzle/0025_language_app_overrides.sql
```

Write each down by hand in `drizzle/down/<tag>.sql` with its `-- guard:` line; `npm test` checks it exists,
`npm run test:db` round-trips it.

## Try the builder (mock data)

```ts
import { createMockRepositories } from '@/shared/data/repositories';
import { assembleLanguageApps, loadLanguageAppsInputs } from '@/features/language-apps';

const repos = createMockRepositories();
const deps = { contentItems: repos.contentItems, engines: repos.engines, overrides: repos.languageAppOverrides };
const inputs = await loadLanguageAppsInputs(deps);          // all languages, one load
console.log(JSON.stringify(assembleLanguageApps(inputs, 'en'), null, 2));
// Seeded packs predate spec 028: every app shows pack-not-ready and missing-icon; visibleCount 0.
// Override fixtures exist only in the mock; a seeded Postgres database has no override rows.
```

## Try the engine change (local API, editor session)

```bash
curl -s localhost:5713/api/engines | jq '.[].cacheable'                 # true, true
curl -s -X PATCH localhost:5713/api/engines/ftm -H 'content-type: application/json' \
  -d '{"cacheable":false}' | jq .cacheable                              # false
```
