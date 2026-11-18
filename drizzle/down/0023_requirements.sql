-- Down of 0023_requirements: saved game asset requirement lists and their activations (CLT-129 POC). Once a list is
-- saved, a rollback past 0023 needs --allow-data-loss.
-- guard: table requirement_activations
-- guard: table engine_requirement_versions
DROP TABLE "requirement_activations";
--> statement-breakpoint
DROP TABLE "engine_requirement_versions";
