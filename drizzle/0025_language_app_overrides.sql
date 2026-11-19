CREATE TABLE "language_app_overrides" (
	"lang_code" text NOT NULL,
	"app_key" text NOT NULL,
	"state" text DEFAULT 'on' NOT NULL,
	"title" text,
	"sort_order" integer,
	"updated_by" text,
	"updated_at" timestamp (3) with time zone NOT NULL,
	CONSTRAINT "language_app_overrides_lang_code_app_key_pk" PRIMARY KEY("lang_code","app_key"),
	CONSTRAINT "language_app_overrides_state_check" CHECK ("language_app_overrides"."state" in ('on', 'off', 'removed'))
);
