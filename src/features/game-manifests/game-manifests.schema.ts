import { sql } from 'drizzle-orm';
import { bigserial, boolean, check, index, integer, pgTable, primaryKey, text, uniqueIndex } from 'drizzle-orm/pg-core';
import { instant } from '@/shared/db/columns';
import type { GameManifestPurpose, GameManifestState } from './game-manifests.types';

/**
 * Manifests (#121, data-model.md): a named, versioned list of games for one language. Each language has exactly one
 * manifest of purpose `language` (the partial unique index). No foreign keys: the rows go with their language through
 * the languages repository's `deleteDependents`.
 */
export const gameManifestsTable = pgTable(
  'game_manifests',
  {
    id: text('id').primaryKey(),
    purpose: text('purpose').$type<GameManifestPurpose>().notNull(),
    /**
     * #122: development, qa or production. The default is for the rows stored before 0039 and the previous image's
     * inserts (it does not know the column): what they publish keeps shipping. This image always sets it.
     */
    state: text('state').$type<GameManifestState>().notNull().default('production'),
    langCode: text('lang_code').notNull(),
    name: text('name').notNull(),
    description: text('description').notNull().default(''),
    /** +1 per saved change. */
    version: integer('version').notNull().default(1),
    createdAt: instant('created_at').notNull(),
    /** An editor's email, or `system` for the start-up change-over. */
    createdBy: text('created_by').notNull(),
    updatedAt: instant('updated_at').notNull(),
    updatedBy: text('updated_by').notNull(),
    /** Insertion order, for ties in the list order. */
    seq: bigserial('seq', { mode: 'number' }).notNull(),
  },
  (table) => [
    check('game_manifests_purpose_check', sql`${table.purpose} in ('language', 'study', 'pilot', 'other')`),
    check('game_manifests_state_check', sql`${table.state} in ('development', 'qa', 'production')`),
    uniqueIndex('game_manifests_one_language_manifest').on(table.langCode).where(sql`${table.purpose} = 'language'`),
    index('game_manifests_lang_code').on(table.langCode),
  ],
);

/** One game of a manifest, at a position, with the content item it pins for each part. */
export const gameManifestEntriesTable = pgTable(
  'game_manifest_entries',
  {
    manifestId: text('manifest_id').notNull(),
    /** `<engine>` or `<engine>:<book>` (spec 026 `appKey`). */
    appKey: text('app_key').notNull(),
    engineSlug: text('engine_slug').notNull(),
    /** `''` for a two-part game. */
    bookSlug: text('book_slug').notNull().default(''),
    /** 1…n, no gaps after a write. */
    position: integer('position').notNull(),
    /** Null only when no engine pack existed at the change-over. */
    engineItemId: text('engine_item_id'),
    /** Null for a two-part game (and when no book pack existed at the change-over). */
    coreItemId: text('core_item_id'),
    langItemId: text('lang_item_id').notNull(),
    /** Null = the default title. */
    title: text('title'),
    /** False = off: kept in place, not shipped. */
    enabled: boolean('enabled').notNull().default(true),
    updatedAt: instant('updated_at').notNull(),
    updatedBy: text('updated_by').notNull(),
  },
  (table) => [
    primaryKey({ columns: [table.manifestId, table.appKey] }),
    index('game_manifest_entries_engine_item').on(table.engineItemId),
    index('game_manifest_entries_core_item').on(table.coreItemId),
    index('game_manifest_entries_lang_item').on(table.langItemId),
  ],
);

/**
 * One-time start-up steps of the manifests that are done (#121 T042): a row per step, by name. The rebuild of the
 * untouched language manifests at pull request 2's first start records itself here so it never runs again.
 */
export const gameManifestStepsTable = pgTable('game_manifest_steps', {
  name: text('name').primaryKey(),
  doneAt: instant('done_at').notNull(),
});
