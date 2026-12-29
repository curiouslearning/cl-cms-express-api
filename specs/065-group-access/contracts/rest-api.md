# REST contract: groups (slice 1)

Mount `/api/groups` (signed-in). Reads: any staff role, session or token (an outside reviewer: 403). Writes: `admin` or `user`, session only.

| Method | Path | Body or query | Success |
|---|---|---|---|
| GET | `/` | `?status=open\|closed`, `?manifestId=` | 200 `{ items: Group[] }` |
| GET | `/:id` | | 200 `Group` |
| POST | `/` | `{ code, name, description? }` | 201 `Group`, `Location` |
| PATCH | `/:id` | `{ name?, description?, status?, expectedVersion? }` | 200 `Group` |
| PUT | `/:id/manifests/:manifestId` | `{ expectedVersion? }` or no body | 200 `Group`; replaces the language's manifest |
| DELETE | `/:id/manifests/:manifestId` | `?expectedVersion=` | 200 `Group` |

There is no `DELETE /:id`. Bodies are strict. A change that changes nothing answers 200 at the same version and
leaves no audit entry. The version is checked before "closed". A PATCH
that reopens a closed group may also rename it.

```json
{
  "id": "…", "code": "pilot-north", "name": "Pilot schools, north", "description": "",
  "status": "open", "version": 2,
  "manifests": [
    { "langCode": "hausa", "manifestId": "…", "name": "Hausa pilot", "purpose": "pilot", "state": "qa",
      "version": 7, "givenAt": "…", "givenBy": "…" }
  ],
  "createdAt": "…", "createdBy": "…", "updatedAt": "…", "updatedBy": "…"
}
```

`manifests` is ordered by language code. `name`, `purpose`, `state` and `version` are the manifest's now.

| Status | Code | When |
|---|---|---|
| 400 | `VALIDATION_ERROR` | Invalid input |
| 403 | `FORBIDDEN` | A contributor or a token on a write; a reviewer on anything |
| 404 | `NOT_FOUND` | Unknown group or manifest; taking away a manifest the group does not list |
| 409 | `GROUP_CODE_TAKEN` | The code belongs to a group, open or closed |
| 409 | `GROUP_CHANGED` | `expectedVersion` is not the current version (`details.version`) |
| 409 | `GROUP_CLOSED` | Any change of a closed group but reopening |
| 422 | `LANGUAGE_PURPOSE` | Giving a language manifest |

Changed: `DELETE /api/game-manifests/:id` answers 409 `MANIFEST_IN_GROUPS` (`details.groups [{ id, code, name }]`)
when a group lists the manifest.
