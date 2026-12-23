-- Down of 0042_audit-log-changes (Git Issue #118): the audit log's `change` entries (every write through REST or MCP)
-- and their columns. The `change` rows are deleted (the old kind check refuses them) and what each change was (via,
-- operation, path, status, records, token_id) is dropped, so once the audit log holds any entry the rollback needs
-- --allow-data-loss, as 0038's down does: the log of every change is lost; the Publish, rollback, promote and move
-- back entries stay. The previous image never writes `change`.
-- guard: table audit_entries
DELETE FROM "audit_entries" WHERE "kind" = 'change';--> statement-breakpoint
DROP INDEX "audit_entries_records";--> statement-breakpoint
ALTER TABLE "audit_entries" DROP COLUMN "token_id";--> statement-breakpoint
ALTER TABLE "audit_entries" DROP COLUMN "records";--> statement-breakpoint
ALTER TABLE "audit_entries" DROP COLUMN "status";--> statement-breakpoint
ALTER TABLE "audit_entries" DROP COLUMN "path";--> statement-breakpoint
ALTER TABLE "audit_entries" DROP COLUMN "operation";--> statement-breakpoint
ALTER TABLE "audit_entries" DROP COLUMN "via";--> statement-breakpoint
ALTER TABLE "audit_entries" DROP CONSTRAINT "audit_entries_kind_check";--> statement-breakpoint
ALTER TABLE "audit_entries" ADD CONSTRAINT "audit_entries_kind_check" CHECK ("audit_entries"."kind" in ('publish', 'rollback', 'promote', 'demote'));
