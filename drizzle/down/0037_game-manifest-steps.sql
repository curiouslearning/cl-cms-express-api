-- Down of 0037_game-manifest-steps (#121 T042): the one-time start-up steps of the manifests that are done. Without
-- the row, the next start of this image rebuilds every language manifest nobody has edited from the app list once more.
-- guard: table game_manifest_steps
DROP TABLE "game_manifest_steps";
