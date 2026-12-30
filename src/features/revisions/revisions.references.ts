import { packIdsOf } from './revisions.files';
import type { RevisionRecord, RevisionsRepository } from './revisions.repository';
import { STALE_AFTER_MS } from './revisions.service';

/** How many of the newest revisions keep the pack versions they use (spec 035, CLT-213 AC11 and AC13). */
export const RECENT_REVISIONS = 10;

/** The pack versions the live and the recent revisions use, by content item id (spec 035 research R2). */
export interface RevisionPackReferences {
  /** The live revision's number; null before the first publish. */
  liveRevision: number | null;
  /** Ids the live revision's language files list. */
  live: Set<string>;
  /** Ids the 10 highest-numbered revisions (any state) and the live revision list. */
  recent: Set<string>;
  /** A publish started less than 10 minutes ago is running (spec 032's stale rule): it may list any version (T010). */
  publishRunning: boolean;
}

/** Reads the revisions each time it is called: three or four reads, no writes. */
export function createRevisionPackReferences(
  repository: Pick<RevisionsRepository, 'findRecent' | 'findLive' | 'findByNumber' | 'findRunning'>,
  now: () => Date = () => new Date(),
): () => Promise<RevisionPackReferences> {
  return async () => {
    const [recentRows, liveHead, running] = await Promise.all([
      repository.findRecent(RECENT_REVISIONS),
      repository.findLive(),
      repository.findRunning(new Date(now().getTime() - STALE_AFTER_MS)),
    ]);
    let liveRow: RevisionRecord | undefined;
    if (liveHead !== undefined) {
      liveRow = recentRows.find((row) => row.number === liveHead.number) ?? (await repository.findByNumber(liveHead.number));
    }
    const live = new Set<string>();
    for (const id of packIdsOf(liveRow?.files ?? null)) live.add(id);
    const recent = new Set(live);
    for (const row of recentRows) for (const id of packIdsOf(row.files)) recent.add(id);
    return { liveRevision: liveHead?.number ?? null, live, recent, publishRunning: running !== undefined };
  };
}
