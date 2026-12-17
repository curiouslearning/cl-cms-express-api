import type { GameManifestEntryRecord, GameManifestRecord } from './game-manifests.repository';

/**
 * No seed rows: every language manifest is made by the start-up step (`ensureLanguageManifests`), on the mocks and on
 * Postgres alike, so the mock data and a seeded database get their manifests from the same rule (spec, analyze).
 */
export const gameManifestsFixtures = (): { manifests: GameManifestRecord[]; entries: GameManifestEntryRecord[] } => ({
  manifests: [],
  entries: [],
});
