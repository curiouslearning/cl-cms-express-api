-- Down of 0000_engines: drops the engine and core tables (and their seq sequences).
-- guard: table core_slugs
-- guard: table cores
-- guard: table engine_slugs
-- guard: table engines
DROP TABLE "engines";
--> statement-breakpoint
DROP TABLE "engine_slugs";
--> statement-breakpoint
DROP TABLE "cores";
--> statement-breakpoint
DROP TABLE "core_slugs";
