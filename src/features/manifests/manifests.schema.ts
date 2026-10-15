import { bigserial, boolean, json, pgTable, text } from 'drizzle-orm/pg-core';
import { instant } from '@/shared/db/columns';
import type { ManifestEntry, ManifestType } from './manifests.types';

export const manifestsTable = pgTable('manifests', {
  id: text('id').primaryKey(),
  type: text('type').$type<ManifestType>().notNull(),
  name: text('name').notNull(),
  /** Language manifests only; "" for `other`. */
  langCode: text('lang_code').notNull(),
  displayName: text('display_name').notNull(),
  displayNameNative: text('display_name_native').notNull(),
  description: text('description').notNull(),
  enabled: boolean('enabled').notNull(),
  /** `json`, not `jsonb`: entries come back with their keys in the order they were written (research R6). */
  entries: json('entries').$type<ManifestEntry[]>().notNull(),
  updatedBy: text('updated_by'),
  createdAt: instant('created_at').notNull(),
  updatedAt: instant('updated_at').notNull(),
  /** Insertion order: ties on (type, name) keep the mock's order. */
  seq: bigserial('seq', { mode: 'number' }).notNull(),
});
