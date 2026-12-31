import { json, pgTable, text } from 'drizzle-orm/pg-core';
import type { Channel } from '@/features/content-items';
import { instant } from '@/shared/db/columns';
import type { PreviewZip } from './previews.repository';

/** Preview capabilities: whoever holds the token may load the preview until it expires. */
export const previewsTable = pgTable('previews', {
  token: text('token').primaryKey(),
  /** The language pack previewed; for a draft (Git Issue #57) the gameplay document that plays. */
  itemId: text('item_id').notNull(),
  /** The old model's channel of a pack's preview, or `draft`: a game with the library as it is now (Git Issue #57). */
  channel: text('channel').$type<Channel | 'draft'>().notNull(),
  /** `json`, not `jsonb`: the zips come back with their keys in the order they were written. */
  zips: json('zips').$type<PreviewZip[]>().notNull(),
  /** Item ids + versions; extracted packages are cached per key. */
  cacheKey: text('cache_key').notNull(),
  createdAt: instant('created_at').notNull(),
  expiresAt: instant('expires_at').notNull(),
});
