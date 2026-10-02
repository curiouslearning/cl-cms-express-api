# cl-cms-api — agent guide

Follow `.specify/memory/constitution.md`; it overrides anything here.

## Workflow

- Run specify → clarify → plan → tasks → analyze → implement straight through; no human review
  stop before implementing. Stop and ask only on a real spec gap, contradiction or product
  decision the spec doesn't settle.
- Commit spec artifacts as `docs(<feature>): ...`, then one commit per task: its code, its
  tests and its `[X]` in `tasks.md`. typecheck, lint and test pass at every commit; no squashing.
  Subject `<type>(<feature>): <TaskID> <summary>`, body `Spec: specs/<feature>/tasks.md#<TaskID>`.

## Commands

- `npm run dev` — watch mode (tsx)
- `npm test` — Gherkin scenarios via Jest + jest-cucumber
- `npm run typecheck` / `npm run lint`
- `npm run build` — typecheck + Vite SSR build → `dist/server.js`; `npm start` runs it
- `npm run db:generate` — generate a Drizzle migration after editing a `*.schema.ts`

## Adding a feature

Mirror `src/features/learners/`:

```
src/features/<feature>/
  index.ts                 # <feature>Module(db): Router — composition root
  <feature>.routes.ts      # HTTP only; parse input with Zod, call service
  <feature>.service.ts     # business rules; deps injected
  <feature>.repository.ts  # Drizzle queries only
  <feature>.schema.ts      # Drizzle tables (re-export from src/shared/db/schema.ts)
  <feature>.validation.ts  # Zod schemas + inferred input types
  <feature>.types.ts       # public API types
  __tests__/
    <feature>.api.feature / .api.steps.ts          # supertest against in-memory DB
    <feature>.service.feature / .service.steps.ts  # fakes, no DB
```

Then mount the router in `src/app.ts` and run `npm run db:generate`.

CMS features (engines, languages, content-items, manifests, users, mcp-tokens, publishing)
have no Drizzle tables yet: `<feature>.repository.ts` is an async interface, backed by
`<feature>.repository.mock.ts` + `<feature>.fixtures.ts`. Real implementations are registered in
`src/shared/data/repositories.ts` (selected by `DATA_SOURCE`). Cross-feature needs are wired as
ports in `src/app.ts`, never by importing another feature's internals.

API scenarios use the shared steps in `test/support/api-steps.ts`: a `*.api.steps.ts` is just
`bindApiFeature(__dirname, '<name>.api.feature')`.

Jest only picks up `*.steps.ts`; load the sibling `.feature` with
`loadFeature(featurePath(__dirname, '<name>.feature'))`.
