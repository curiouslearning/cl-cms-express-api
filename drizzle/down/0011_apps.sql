-- Down of 0011_apps: the lang_code index goes with app_contents.
-- guard: table app_contents
-- guard: table apps
DROP TABLE "app_contents";
--> statement-breakpoint
DROP TABLE "apps";
