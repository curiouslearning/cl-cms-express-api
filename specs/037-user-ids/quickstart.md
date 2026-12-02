# Quickstart: user ids and deactivation (spec 037-user-ids)

Mock data (`DATA_SOURCE=mock`, `npm run dev`), as the admin (`X-Mock-User: admin@curiouslearning.org`):

1. `GET /api/users`: every user has an `id`.
2. `GET /api/me` as the editor: `user.id` is the editor's id.
3. `DELETE /api/users/editor@curiouslearning.org` → `204`. As the editor, `GET /api/engines` → `401`;
   `GET /api/users` no longer lists them; `GET /api/mcp-tokens?scope=all` has none of theirs.
4. `POST /api/users` `{ "email": "editor@curiouslearning.org" }` → `201` with the **same** `id` as in step 2.

Postgres: on a database seeded before 0030, the migration gives the fixture users random ids and `npm run db:seed`
keeps them (it never changes an existing row); `npm run db:reset` gives them their fixed fixture ids (`b1000000-0000-4000-8000-00000000000{1,2,3}`).
`npm run db:migrate` adds `users.id` (filled for existing rows), `deactivated_at`, `deactivated_by`;
`npm run db:rollback -- --to 0029_pending_pack_deletions` is refused while users exist (exit 3), as designed
(research R3).
