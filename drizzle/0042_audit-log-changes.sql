ALTER TABLE "audit_entries" DROP CONSTRAINT "audit_entries_kind_check";--> statement-breakpoint
ALTER TABLE "audit_entries" ADD COLUMN "via" text;--> statement-breakpoint
ALTER TABLE "audit_entries" ADD COLUMN "operation" text;--> statement-breakpoint
ALTER TABLE "audit_entries" ADD COLUMN "path" text;--> statement-breakpoint
ALTER TABLE "audit_entries" ADD COLUMN "status" integer;--> statement-breakpoint
ALTER TABLE "audit_entries" ADD COLUMN "records" text[] DEFAULT '{}'::text[] NOT NULL;--> statement-breakpoint
ALTER TABLE "audit_entries" ADD COLUMN "token_id" text;--> statement-breakpoint
CREATE INDEX "audit_entries_records" ON "audit_entries" USING gin ("records");--> statement-breakpoint
ALTER TABLE "audit_entries" ADD CONSTRAINT "audit_entries_kind_check" CHECK ("audit_entries"."kind" in ('publish', 'rollback', 'promote', 'demote', 'change'));