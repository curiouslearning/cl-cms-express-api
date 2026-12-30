CREATE TABLE "review_assignment_checks" (
	"id" text PRIMARY KEY NOT NULL,
	"assignment_id" text NOT NULL,
	"position" integer NOT NULL,
	"place" integer NOT NULL,
	"asset_id" text NOT NULL,
	"asset_type" text NOT NULL,
	"subject" text NOT NULL,
	"sound_id" text,
	"verdict" text,
	"comment" text,
	"audio_version_id" text,
	"answered_at" timestamp (3) with time zone,
	"answered_by" text,
	CONSTRAINT "review_assignment_checks_subject_unique" UNIQUE NULLS NOT DISTINCT("assignment_id","asset_id","subject","sound_id")
);
--> statement-breakpoint
CREATE TABLE "review_assignments" (
	"id" text PRIMARY KEY NOT NULL,
	"kind" text NOT NULL,
	"language_code" text NOT NULL,
	"title" text NOT NULL,
	"checklist" text NOT NULL,
	"reviewer_id" text NOT NULL,
	"due_on" date NOT NULL,
	"created_at" timestamp (3) with time zone NOT NULL,
	"created_by" text NOT NULL,
	"cancelled_at" timestamp (3) with time zone,
	"cancelled_by" text,
	"seq" integer GENERATED ALWAYS AS IDENTITY (sequence name "review_assignments_seq_seq" INCREMENT BY 1 MINVALUE 1 MAXVALUE 2147483647 START WITH 1 CACHE 1)
);
--> statement-breakpoint
CREATE INDEX "review_assignment_checks_order_idx" ON "review_assignment_checks" USING btree ("assignment_id","position");--> statement-breakpoint
CREATE INDEX "review_assignments_language_idx" ON "review_assignments" USING btree ("language_code");--> statement-breakpoint
CREATE INDEX "review_assignments_reviewer_idx" ON "review_assignments" USING btree ("reviewer_id");