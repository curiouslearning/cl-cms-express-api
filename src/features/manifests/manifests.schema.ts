import { bigserial, boolean, json, pgTable, text } from 'drizzle-orm/pg-core';
import { instant } from '@/shared/db/columns';

/**
 * The old publishing model's curated manifests. Nothing reads or writes them since Git Issue #45 (the manifests of
 * today are `game_manifests`). The definition stays until the table is exported and dropped in a later release:
 * without it, the next `npm run db:generate` would write a migration that drops the table
 * (`migrations.service.feature`).
 */
export const manifestsTable = pgTable('manifests', {
  id: text('id').primaryKey(),
  type: text('type').notNull(),
  name: text('name').notNull(),
  /** Language manifests only; "" for `other`. */
  langCode: text('lang_code').notNull(),
  displayName: text('display_name').notNull(),
  displayNameNative: text('display_name_native').notNull(),
  description: text('description').notNull(),
  enabled: boolean('enabled').notNull(),
  /** `json`, not `jsonb`: entries come back with their keys in the order they were written (research R6). */
  entries: json('entries').notNull(),
  updatedBy: text('updated_by'),
  createdAt: instant('created_at').notNull(),
  updatedAt: instant('updated_at').notNull(),
  /** Insertion order. */
  seq: bigserial('seq', { mode: 'number' }).notNull(),
});
