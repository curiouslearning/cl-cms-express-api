CREATE TABLE "app_content_references" (
	"content_version_id" text NOT NULL,
	"content_id" text NOT NULL,
	"schema_id" text NOT NULL,
	"path" text NOT NULL,
	"ref_type" text NOT NULL,
	"target_id" text NOT NULL,
	"fingerprint" text NOT NULL,
	CONSTRAINT "app_content_references_content_version_id_path_pk" PRIMARY KEY("content_version_id","path")
);
--> statement-breakpoint
CREATE TABLE "app_content_versions" (
	"id" text PRIMARY KEY NOT NULL,
	"content_id" text NOT NULL,
	"app_id" text NOT NULL,
	"schema_id" text NOT NULL,
	"schema_version" text NOT NULL,
	"data" json NOT NULL,
	"resolved" json,
	"has_references" boolean NOT NULL,
	"source" text NOT NULL,
	"based_on_version_id" text,
	"created_at" timestamp (3) with time zone NOT NULL,
	"created_by" text NOT NULL,
	"seq" integer GENERATED ALWAYS AS IDENTITY (sequence name "app_content_versions_seq_seq" INCREMENT BY 1 MINVALUE 1 MAXVALUE 2147483647 START WITH 1 CACHE 1)
);
--> statement-breakpoint
CREATE TABLE "app_schema_activations" (
	"id" text PRIMARY KEY NOT NULL,
	"app_id" text NOT NULL,
	"schema_id" text NOT NULL,
	"revision" integer NOT NULL,
	"previous_schema_id" text,
	"activated_at" timestamp (3) with time zone NOT NULL,
	"activated_by" text NOT NULL,
	"seq" integer GENERATED ALWAYS AS IDENTITY (sequence name "app_schema_activations_seq_seq" INCREMENT BY 1 MINVALUE 1 MAXVALUE 2147483647 START WITH 1 CACHE 1)
);
--> statement-breakpoint
CREATE TABLE "app_schema_versions" (
	"id" text PRIMARY KEY NOT NULL,
	"app_id" text NOT NULL,
	"revision" integer NOT NULL,
	"schema_version" text NOT NULL,
	"definition" json NOT NULL,
	"compiled" json NOT NULL,
	"public_schema" json NOT NULL,
	"warnings" json NOT NULL,
	"version_suggestion" json NOT NULL,
	"source" text NOT NULL,
	"source_url" text,
	"created_at" timestamp (3) with time zone NOT NULL,
	"created_by" text NOT NULL,
	CONSTRAINT "app_schema_versions_app_revision_unique" UNIQUE("app_id","revision"),
	CONSTRAINT "app_schema_versions_app_version_unique" UNIQUE("app_id","schema_version")
);
--> statement-breakpoint
ALTER TABLE "app_contents" ADD COLUMN "synced_at" timestamp (3) with time zone;--> statement-breakpoint
ALTER TABLE "apps" ADD COLUMN "active_schema_id" text;--> statement-breakpoint
CREATE INDEX "app_content_references_target_idx" ON "app_content_references" USING btree ("ref_type","target_id");--> statement-breakpoint
CREATE INDEX "app_content_references_content_idx" ON "app_content_references" USING btree ("content_id","schema_id");--> statement-breakpoint
CREATE INDEX "app_content_versions_content_schema_idx" ON "app_content_versions" USING btree ("content_id","schema_id","seq");--> statement-breakpoint
CREATE INDEX "app_content_versions_app_schema_idx" ON "app_content_versions" USING btree ("app_id","schema_id");--> statement-breakpoint
CREATE INDEX "app_schema_activations_app_idx" ON "app_schema_activations" USING btree ("app_id");