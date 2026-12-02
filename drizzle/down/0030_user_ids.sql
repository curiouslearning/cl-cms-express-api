-- Down of 0030_user_ids: users' stable ids and their deactivation (spec 037-user-ids, CLT-185). Every user has an id,
-- so on any database with users the rollback needs --allow-data-loss (research R3): ids that later records store would
-- be lost; re-applying the migration gives every user a new one. Deactivated users become allowlisted again on the
-- previous schema: right after such a rollback, remove each of them again with the previous image
-- (DELETE /api/users/{email}), which deletes the row.
-- guard: column users.deactivated_by
-- guard: column users.deactivated_at
-- guard: column users.id
DROP INDEX "users_id_unique";
--> statement-breakpoint
ALTER TABLE "users" DROP COLUMN "deactivated_by";
--> statement-breakpoint
ALTER TABLE "users" DROP COLUMN "deactivated_at";
--> statement-breakpoint
ALTER TABLE "users" DROP COLUMN "id";
