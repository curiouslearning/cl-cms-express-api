-- Down of 0039_game-manifest-state (Git Issue #122): the state of each manifest (development, qa, production). Without
-- it the previous image publishes every language manifest, as it did before #122. A manifest in Development or QA
-- holds data here: rolling back needs --allow-data-loss and loses which manifests were not yet published.
-- guard: column game_manifests.state default 'production'
ALTER TABLE "game_manifests" DROP CONSTRAINT "game_manifests_state_check";
--> statement-breakpoint
ALTER TABLE "game_manifests" DROP COLUMN "state";
