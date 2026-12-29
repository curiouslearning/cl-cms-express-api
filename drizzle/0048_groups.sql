CREATE TABLE "group_manifests" (
	"group_id" text NOT NULL,
	"lang_code" text NOT NULL,
	"manifest_id" text NOT NULL,
	"given_at" timestamp (3) with time zone NOT NULL,
	"given_by" text NOT NULL,
	CONSTRAINT "group_manifests_group_id_lang_code_pk" PRIMARY KEY("group_id","lang_code")
);
--> statement-breakpoint
CREATE TABLE "groups" (
	"id" text PRIMARY KEY NOT NULL,
	"code" text NOT NULL,
	"name" text NOT NULL,
	"description" text DEFAULT '' NOT NULL,
	"status" text DEFAULT 'open' NOT NULL,
	"version" integer DEFAULT 1 NOT NULL,
	"created_at" timestamp (3) with time zone NOT NULL,
	"created_by" text NOT NULL,
	"updated_at" timestamp (3) with time zone NOT NULL,
	"updated_by" text NOT NULL,
	"seq" bigserial NOT NULL,
	CONSTRAINT "groups_code_unique" UNIQUE("code"),
	CONSTRAINT "groups_status_check" CHECK ("groups"."status" in ('open', 'closed'))
);
--> statement-breakpoint
CREATE INDEX "group_manifests_manifest" ON "group_manifests" USING btree ("manifest_id");