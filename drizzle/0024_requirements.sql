CREATE TABLE "engine_requirement_versions" (
	"id" text PRIMARY KEY NOT NULL,
	"engine_slug" text NOT NULL,
	"core_slug" text DEFAULT '' NOT NULL,
	"revision" integer NOT NULL,
	"note" text NOT NULL,
	"rules" json NOT NULL,
	"source" text NOT NULL,
	"created_at" timestamp (3) with time zone NOT NULL,
	"created_by" text NOT NULL,
	CONSTRAINT "engine_requirement_versions_scope_revision_unique" UNIQUE("engine_slug","core_slug","revision")
);
--> statement-breakpoint
CREATE TABLE "requirement_activations" (
	"id" text PRIMARY KEY NOT NULL,
	"engine_slug" text NOT NULL,
	"core_slug" text DEFAULT '' NOT NULL,
	"version_id" text NOT NULL,
	"revision" integer NOT NULL,
	"previous_revision" integer,
	"activated_at" timestamp (3) with time zone NOT NULL,
	"activated_by" text NOT NULL,
	"seq" integer GENERATED ALWAYS AS IDENTITY (sequence name "requirement_activations_seq_seq" INCREMENT BY 1 MINVALUE 1 MAXVALUE 2147483647 START WITH 1 CACHE 1)
);
--> statement-breakpoint
CREATE INDEX "requirement_activations_scope_idx" ON "requirement_activations" USING btree ("engine_slug","core_slug");