CREATE TABLE "revisions" (
	"number" integer PRIMARY KEY NOT NULL,
	"state" text NOT NULL,
	"started_by" text NOT NULL,
	"bucket" text NOT NULL,
	"started_at" timestamp (3) with time zone NOT NULL,
	"finished_at" timestamp (3) with time zone,
	"files" json,
	"summary" json,
	"warnings" json DEFAULT '[]'::json NOT NULL,
	"error" json,
	CONSTRAINT "revisions_state_check" CHECK ("revisions"."state" in ('running', 'published', 'failed'))
);
--> statement-breakpoint
CREATE UNIQUE INDEX "revisions_one_running" ON "revisions" USING btree ("state") WHERE "revisions"."state" = 'running';