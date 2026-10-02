import { sqliteTable, text, integer } from 'drizzle-orm/sqlite-core';

export const learners = sqliteTable('learners', {
  id: text('id').primaryKey(),
  name: text('name').notNull(),
  email: text('email').notNull().unique(),
  createdAt: integer('created_at', { mode: 'timestamp_ms' }).notNull(),
});

export type LearnerRow = typeof learners.$inferSelect;
export type NewLearnerRow = typeof learners.$inferInsert;
