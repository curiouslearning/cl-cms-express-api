import { pgTable, text, varchar } from 'drizzle-orm/pg-core';
import { instant } from '@/shared/db/columns';
import { statusColumn } from '@/shared/state-machine';
import { languageStatus, type LanguageDirection, type LanguageScript } from './languages.status';

export const languagesTable = pgTable('languages', {
  code: text('code').primaryKey(),
  tagId: text('tag_id').notNull(),
  displayName: text('display_name').notNull(),
  displayNameNative: text('display_name_native').notNull(),
  languageInEnglishName: text('language_in_english_name').notNull(),
  description: text('description').notNull(),
  createdAt: instant('created_at').notNull(),
  /** draft / active / retired (CLT-122). Defaults to draft, what the API creates (Git Issue #73, migration 0035). */
  status: statusColumn('status', languageStatus, 'draft'),
  script: varchar('script', { length: 32 }).$type<LanguageScript>().notNull().default('Latin'),
  direction: varchar('direction', { length: 3 }).$type<LanguageDirection>().notNull().default('ltr'),
});
