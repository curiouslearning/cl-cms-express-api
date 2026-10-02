import type { Channel } from '@/features/content-items';

export interface PreviewZip {
  /** "core", "book-<slug>" or "lang-<code>". */
  name: string;
  itemId: string;
  version: number;
  size: number;
  storageKey: string;
}

export interface PreviewRecord {
  /** Unguessable capability; whoever holds it may load the preview. */
  token: string;
  itemId: string;
  channel: Channel;
  zips: PreviewZip[];
  /** Item ids + versions; extracted packages are cached per key. */
  cacheKey: string;
  createdAt: Date;
  expiresAt: Date;
}

/** Data-access port for preview capabilities. The mock keeps them in memory (one instance). */
export interface PreviewsRepository {
  insert: (row: PreviewRecord) => Promise<PreviewRecord>;
  /** Undefined when unknown or expired at `now`. */
  findByToken: (token: string, now: Date) => Promise<PreviewRecord | undefined>;
}
