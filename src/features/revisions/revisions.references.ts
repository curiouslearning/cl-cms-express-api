import type { RevisionRecord, RevisionsRepository } from './revisions.repository';
import { STALE_AFTER_MS } from './revisions.service';
import type { RevisionFile } from './revisions.types';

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

const LANGUAGE_FILE = /^static\/v2\/languages\/[^/]+\.json$/;

const isObject = (value: unknown): value is Record<string, unknown> => typeof value === 'object' && value !== null;

const listOf = (value: unknown): unknown[] => (Array.isArray(value) ? (value as unknown[]) : []);

/** Adds the pack ids of the recorded language files to `into`. `index.json` lists no packs and is skipped. */
const addPackIds = (files: readonly RevisionFile[] | null, into: Set<string>): void => {
  for (const file of files ?? []) {
    if (!LANGUAGE_FILE.test(file.path) || !isObject(file.json)) continue;
    for (const app of listOf(file.json['apps'])) {
      if (!isObject(app)) continue;
      for (const pack of listOf(app['packs'])) if (isObject(pack) && typeof pack['id'] === 'string') into.add(pack['id']);
    }
  }
};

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
    addPackIds(liveRow?.files ?? null, live);
    const recent = new Set(live);
    for (const row of recentRows) addPackIds(row.files, recent);
    return { liveRevision: liveHead?.number ?? null, live, recent, publishRunning: running !== undefined };
  };
}
