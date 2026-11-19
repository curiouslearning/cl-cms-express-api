import { sql } from 'drizzle-orm';
import { check, integer, pgTable, primaryKey, text } from 'drizzle-orm/pg-core';
import { instant } from '@/shared/db/columns';
import type { AppState } from './language-apps.types';

/**
 * Sparse per-language overrides of the automatic app list (spec 029, CLT-206): no row = state `on`, default title, no
 * saved order. No foreign key: the rows go with their language through the languages repository's `deleteDependents`.
 */
export const languageAppOverridesTable = pgTable(
  'language_app_overrides',
  {
    langCode: text('lang_code').notNull(),
    /** `<engine>` or `<engine>:<book>` (spec 026 `appKey`). */
    appKey: text('app_key').notNull(),
    state: text('state').$type<AppState>().notNull().default('on'),
    /** Null, empty or whitespace only = the default title. */
    title: text('title'),
    /** Null = no saved order. */
    sortOrder: integer('sort_order'),
    updatedBy: text('updated_by'),
    updatedAt: instant('updated_at').notNull(),
  },
  (table) => [
    primaryKey({ columns: [table.langCode, table.appKey] }),
    check('language_app_overrides_state_check', sql`${table.state} in ('on', 'off', 'removed')`),
  ],
);
