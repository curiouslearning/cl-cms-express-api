CREATE TABLE "core_slugs" (
	"engine_slug" text NOT NULL,
	"slug" text NOT NULL,
	"created_by" text,
	"created_at" timestamp (3) with time zone NOT NULL,
	CONSTRAINT "core_slugs_engine_slug_slug_pk" PRIMARY KEY("engine_slug","slug")
);
--> statement-breakpoint
CREATE TABLE "cores" (
	"engine_slug" text NOT NULL,
	"slug" text NOT NULL,
	"title" text NOT NULL,
	"created_at" timestamp (3) with time zone NOT NULL,
	"seq" bigserial NOT NULL,
	CONSTRAINT "cores_engine_slug_slug_pk" PRIMARY KEY("engine_slug","slug")
);
--> statement-breakpoint
CREATE TABLE "engine_slugs" (
	"slug" text PRIMARY KEY NOT NULL,
	"created_by" text,
	"created_at" timestamp (3) with time zone NOT NULL
);
--> statement-breakpoint
CREATE TABLE "engines" (
	"slug" text PRIMARY KEY NOT NULL,
	"title" text NOT NULL,
	"url_template" text NOT NULL,
	"user_type" text NOT NULL,
	"has_core_level" boolean NOT NULL,
	"orientation" text NOT NULL,
	"created_at" timestamp (3) with time zone NOT NULL
);
