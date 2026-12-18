CREATE TABLE "audit_entries" (
	"id" text PRIMARY KEY NOT NULL,
	"kind" text NOT NULL,
	"outcome" text NOT NULL,
	"at" timestamp (3) with time zone NOT NULL,
	"actor_user_id" text NOT NULL,
	"actor_email" text NOT NULL,
	"revision" integer,
	"rollback_of" integer,
	"languages" json NOT NULL,
	"manifests" json NOT NULL,
	"reason" json,
	"seq" bigserial NOT NULL,
	CONSTRAINT "audit_entries_kind_check" CHECK ("audit_entries"."kind" in ('publish', 'rollback', 'promote', 'demote')),
	CONSTRAINT "audit_entries_outcome_check" CHECK ("audit_entries"."outcome" in ('succeeded', 'failed', 'refused'))
);
--> statement-breakpoint
CREATE INDEX "audit_entries_at" ON "audit_entries" USING btree ("at");