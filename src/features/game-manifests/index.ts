// Manifests (#121): per-language lists of games with a pinned version of each part.
import type { Router } from 'express';
import { createGameManifestsRouter } from './game-manifests.routes';
import type { GameManifestsService } from './game-manifests.service';

/** Composition root: the routes over a manifests service (app.ts builds the service, which the languages port uses too). */
export function gameManifestsModule(service: GameManifestsService): Router {
  return createGameManifestsRouter(service);
}

export { GAME_MANIFEST_PURPOSES, GAME_MANIFEST_STATES } from './game-manifests.types';
export type {
  GameManifestPurpose,
  GameManifestState,
  ManifestActor,
  ManifestPublished,
  ManifestStateChange,
  ManifestStateMove,
  ManifestStateReason,
} from './game-manifests.types';
export { gameManifestEntriesTable, gameManifestStepsTable, gameManifestsTable } from './game-manifests.schema';
export type {
  GameManifestEntryRecord,
  GameManifestFilter,
  GameManifestRecord,
  GameManifestsRepository,
  ManifestGroup,
  StoredGameManifest,
} from './game-manifests.repository';
export { gameManifestsFixtures } from './game-manifests.fixtures';
export { createMockGameManifestsRepository } from './game-manifests.repository.mock';
export { pinnedItemIds } from './game-manifests.repository';
export { createPostgresGameManifestsRepository, deleteGameManifestsOfLanguage, lockGameManifestIn, pinnedItemIdsIn } from './game-manifests.repository.postgres';
export { ensureLanguageManifests } from './game-manifests.adopt';
export { assertQaRoot, createQaLocation, DEFAULT_QA_ROOT } from './game-manifests.qa';
export type { QaLocation } from './game-manifests.qa';
export type { EnsureLanguageManifestsDeps } from './game-manifests.adopt';
export { createGameManifestsService } from './game-manifests.service';
export type { GameManifestsDeps, GameManifestsService } from './game-manifests.service';
export { gameManifestsTools } from './mcp/game-manifests.tools';
