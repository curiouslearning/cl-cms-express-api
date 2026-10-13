import { pgTable, text } from 'drizzle-orm/pg-core';
import { instant } from '@/shared/db/columns';

export const languagesTable = pgTable('languages', {
  code: text('code').primaryKey(),
  tagId: text('tag_id').notNull(),
  displayName: text('display_name').notNull(),
  displayNameNative: text('display_name_native').notNull(),
  languageInEnglishName: text('language_in_english_name').notNull(),
  description: text('description').notNull(),
  createdAt: instant('created_at').notNull(),
});
