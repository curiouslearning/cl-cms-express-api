import type { RevisionRecord } from './revisions.repository';

/** A fresh environment has no revision (spec 032). */
export const revisionsFixtures = (): RevisionRecord[] => [];
