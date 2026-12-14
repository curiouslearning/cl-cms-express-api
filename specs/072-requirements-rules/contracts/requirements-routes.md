# Contract: the requirements routes after #72

Mount `/api/requirements` (signed in). Every route exists under `/:slug` (an engine's list) and `/:slug/cores/:core` (a
book's list): 18 operations. `slug` and `core` are 1 to 64 characters; `revision` is a whole number from 1. Bodies and
success answers are unchanged (DEVSPEC 20.1); only the **bold** 404s change.

| Method | Path (after the base) | Who | Success | Unknown engine or book | Other errors |
|---|---|---|---|---|---|
| GET | `` | anyone signed in | 200 the list in force | **404 (was "No requirements for …")** | 404 "No requirements for …" (known scope, no list in use) |
| POST | `` | admin | 201 the version | 404 | 400; 409 `REQUIREMENTS_REVISION_CONFLICT` `{latestRevision}`; 409 a save at the same moment |
| GET | `/versions` | anyone signed in | 200 `{ versions }`, newest first | 404 | |
| GET | `/versions/:revision` | anyone signed in | 200 the version | **404 (was "No version N for …")** | 400 bad revision; 404 "No version N for …" (known scope) |
| POST | `/versions/:revision/activate` | admin | 200 the version, now active | **404 (was "No version N for …")** | 400 bad revision; 404 "No version N for …" (known scope) |
| GET | `/log` | anyone signed in | 200 `{ entries }` | 404 | |
| GET | `/check?language=` | anyone signed in | 200 the check | 404 | 400; 404 unknown language |
| POST | `/dry-run` | admin | 200 the check, nothing stored | 404 | 400 |
| POST | `/import` | admin | 201 a new version, or 200 one equal to an existing version (`created`) | 404 | 400 |

The unknown-scope message is the same on every row:

- `Unknown engine "<slug>"` when no engine has that slug (checked first);
- `Unknown book "<core>" for engine "<slug>"` when the engine has no such book.

Not signed in: 401. Signed in without the admin role on an admin route: 403. Both come before the scope check.

MCP: `requirements_get` and `requirements_check` answer any 404 above as `NOT_FOUND`, with their next step
(`docs/mcp-tools.md`, unchanged).

## `language_apps_set_state` (texts only)

Input `{ language, appKey, state }`, `state` one of `on`, `off`, `removed`. Unchanged behaviour, now described as:

- `off`: stays in the list, not published.
- `removed`: stays in the list, not visible and not published; keeps its title and saved order; left out of the
  reorder (`language_apps_set_order` names every app that isn't removed); `on` brings it back.
