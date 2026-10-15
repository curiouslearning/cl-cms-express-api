CREATE TABLE "previews" (
	"token" text PRIMARY KEY NOT NULL,
	"item_id" text NOT NULL,
	"channel" text NOT NULL,
	"zips" json NOT NULL,
	"cache_key" text NOT NULL,
	"created_at" timestamp (3) with time zone NOT NULL,
	"expires_at" timestamp (3) with time zone NOT NULL
);
