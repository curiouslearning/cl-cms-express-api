CREATE TABLE "users" (
	"email" text PRIMARY KEY NOT NULL,
	"role" text NOT NULL,
	"note" text,
	"added_by" text,
	"auto_add_manifest" text,
	"created_at" timestamp (3) with time zone NOT NULL
);
--> statement-breakpoint
CREATE INDEX "users_auto_add_manifest_idx" ON "users" USING btree ("auto_add_manifest");