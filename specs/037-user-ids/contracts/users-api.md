# Contract: users API changes (spec 037-user-ids)

Documented in `docs/openapi.yaml`. Paths, security and roles are unchanged.

## Read models

- `User` gains `id` (string, UUID, required).
- `SessionUser` (`GET /api/me`, `GET /api/session`, sign-in answers) gains `id` (string, UUID, required).

## Behaviour changes

| Operation | Before | After |
| --- | --- | --- |
| `GET /api/users` | every row | active users only |
| `GET/PATCH /api/users/{email}` | 404 when unknown | 404 when unknown **or removed** |
| `DELETE /api/users/{email}` | deletes the row (and the tokens) | deactivates the row (time, the caller's id), deletes the tokens; 404 when unknown or already removed |
| `POST /api/users` | 409 when the email exists | 409 when the email is **active**; a removed email is reactivated: `201`, `Location`, the **old id** |

## Port

```ts
interface UserRef { id: string; email: string; active: boolean }
type UsersById = (ids: readonly string[]) => Promise<UserRef[]>; // one per known distinct id, by email
```
