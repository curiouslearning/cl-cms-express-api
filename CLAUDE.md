# cl-cms-api — agent guide

Follow `.specify/memory/constitution.md`; it overrides anything here.

## Workflow

- Run specify → clarify → plan → tasks → analyze → implement straight through; no human review
  stop before implementing. Stop and ask only on a real spec gap, contradiction or product
  decision the spec doesn't settle.
- Commit spec artifacts as `docs(<feature>): ...`, then one commit per task: its code, its
  tests and its `[X]` in `tasks.md`. Write the scenarios first and see them fail (red) before
  implementing. `npm run typecheck`, `npm run lint` and `npm run test:coverage` (≥ 80%) pass
  before every commit; run them as their own step. No squashing, rebasing or `--no-verify`.
  Subject `<type>(<feature>): <TaskID> <summary>`, body `Spec: specs/<feature>/tasks.md#<TaskID>`.
- An independent QA agent verifies the work; its findings become new tasks, each its own commit.

## Commands

- `npm ci` — install (no C++ build tools needed; a test rejects packages that need node-gyp)
- `npm run dev` — watch mode (tsx); `npm run build` → `dist/server.js`; `npm start` runs it
- `npm test` — Gherkin scenarios via Jest + jest-cucumber
- `npm run test:coverage` — the gate: tests plus the 80% coverage threshold
- `npm run typecheck` / `npm run lint`

There is no database yet: all CMS data comes from mock repositories (`DATA_SOURCE=mock`).
Postgres (Drizzle + `pg`) arrives with B-LATER-1.

## Adding a feature

The layout is explained with a **made-up feature, `widgets`**. It does not exist in `src/`; copy the shape, not the
names. Real features to read alongside it: `engines`, `languages` and `mcp-tokens`.

```
src/features/widgets/
  index.ts                     # widgetsModule(deps): Router, the composition root; re-exports the public API
  widgets.routes.ts            # HTTP only: parse params/body/query with Zod, guard roles, call the service
  widgets.service.ts           # business rules; deps injected (repository, ports, clock, id generator)
  widgets.repository.ts        # async interface: WidgetsRepository and its WidgetRecord
  widgets.repository.mock.ts   # createMockWidgetsRepository(): in-memory implementation
  widgets.fixtures.ts          # seed records for the mock (fresh copy per repository)
  widgets.validation.ts        # Zod schemas + z.infer input types
  widgets.types.ts             # public API types (what the routes send back)
  __tests__/
    widgets.api.feature        # Gherkin through HTTP (supertest against the whole app)
    widgets.api.steps.ts       # just: bindApiFeature(__dirname, 'widgets.api.feature')
    widgets.service.feature    # business rules with fakes
    widgets.service.steps.ts   # loadFeature(featurePath(__dirname, 'widgets.service.feature'))
```

What goes where:

- **`index.ts`** exports `widgetsModule({ repository, onChange })`, which builds the service and returns its
  router. It also exports `createMockWidgetsRepository` and the `WidgetsRepository` and `Widget` types.
  Nothing outside the feature imports any other file of it; the architecture test enforces this.
- **`widgets.routes.ts`**: `router.get('/:id', …)` parses `req.params` with a schema from `widgets.validation.ts`,
  calls `service.get(id)` and sends JSON. Writes add `requireRole(EDITOR_ROLES)` from `@/shared/auth/auth`. Creates
  answer `201` with `Location`, deletes `204`. Errors are thrown as `AppError` subclasses, never sent by hand.
- **`widgets.service.ts`**: `createWidgetsService({ repository, onChange })` holds the rules ("a widget name is
  unique", "deleting a published widget is a conflict") and never sees `req` or `res`.
- **`widgets.repository.ts` / `.mock.ts` / `.fixtures.ts`**: the interface is what a real implementation (Postgres,
  B-LATER-1) will implement later. The mock keeps records in a `Map`, seeded from the fixtures.
- **Cross-feature needs** (for example "does this engine exist?") are ports in the service deps, such as
  `engineExists: (slug) => Promise<boolean>`. `src/app.ts` wires them; `widgets` never imports `@/features/engines`
  internals.

Wiring it in:

1. **Register the repository** in `src/shared/data/repositories.ts`: add `widgets: WidgetsRepository` to
   `Repositories` and `widgets: createMockWidgetsRepository()` to `createMockRepositories()`.
2. **Mount it** in `buildCms` (`src/app.ts`) by adding a row to the mount table, with an access level:
   `{ path: '/api/widgets', access: 'signed-in', router: widgetsModule({ repository: repos.widgets, onChange }) }`.
   The levels are `public` (no credential), `signed-in` (session or bearer token) and `session` (session only).
   Role checks stay on the routes (`requireRole`).
3. **Document it** in `docs/openapi.yaml`. Add each operation with its `operationId`, `security` matching the
   access level (`[]` for public; `cookieAuth` only for session-only) and `x-roles` matching the route's
   `requireRole`. Add a `400` response on every operation with a path parameter, and its schemas. The contract test
   (`src/shared/http/__tests__/contract.feature`) fails until the mounted routes, their security and their roles
   all match the document.
4. **Test it**: write the scenarios first, run them and see them fail (red), then implement. Run
   `npm run typecheck`, `npm run lint` and `npm run test:coverage` (≥ 80%) before committing.

Jest only picks up `*.steps.ts`; load the sibling `.feature` with
`loadFeature(featurePath(__dirname, '<name>.feature'))`. API steps live in `test/support/api-steps.ts`.
