# Quickstart: checking slice 1

On a local stack with seeded data, never the live test server:

1. Sign in as an editor. Create a pilot manifest and add a game.
2. Note the output of `GET /api/revisions/preview`.
3. `POST /api/groups` with `{ "code": "pilot-north", "name": "Pilot schools, north" }`: 201, version 1.
4. `PUT /api/groups/<id>/manifests/<manifest id>`: the group lists it, version 2.
5. Repeat step 4 with a second pilot manifest of the same language: it replaces the first.
6. Repeat step 4 with a language manifest: 422 `LANGUAGE_PURPOSE`. With an edit token: 403.
7. `DELETE /api/game-manifests/<second manifest>`: 409 `MANIFEST_IN_GROUPS`, naming the group.
8. Close the group and repeat step 4: 409 `GROUP_CLOSED`. Create a group with the same code: 409 `GROUP_CODE_TAKEN`.
9. As an admin, `GET /api/audit-log?record=<group id>`: one entry per stored change, with the manifest ids.
10. `GET /api/revisions/preview` again: the same as in step 2.
