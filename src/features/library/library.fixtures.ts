import type { SyllableRecord } from './library.repository';

/** What the library seeds: nothing yet (syllables and sentences are authored). The seed path exists so a seed run
 * registers whatever a later fixture adds, in the same way as every other write. */
export interface LibrarySeed {
  syllables: SyllableRecord[];
}

export const libraryFixtures = (): LibrarySeed => ({ syllables: [] });
