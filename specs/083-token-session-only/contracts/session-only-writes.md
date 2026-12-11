# Contract: the four writes become session-only

| Operation (`operationId` in `docs/openapi.yaml`) | Route | Roles (`x-roles`) | `security` before | `security` after |
|---|---|---|---|---|
| rebuild request | `POST /api/publishing/rebuild-requests` | admin, user | cookie or bearer | `cookieAuth` only |
| delete one version | `DELETE /api/content-items/{id}` | admin, user | cookie or bearer | `cookieAuth` only |
| remove superseded versions | `DELETE /api/content-items/superseded` | admin, user | cookie or bearer | `cookieAuth` only |
| create a preview | `POST /api/content-items/{id}/previews` | any | cookie or bearer | `cookieAuth` only |

Refusal for a bearer token, on all four, before the role check and any lookup:

```json
HTTP/1.1 403
{ "error": { "code": "FORBIDDEN", "message": "This action requires a signed-in session" } }
```

Success responses are unchanged.
