import { pgTable, text } from 'drizzle-orm/pg-core';
import { instant } from '@/shared/db/columns';

/** Signed-in browser sessions. */
export const sessionsTable = pgTable('sessions', {
  /** Opaque, unguessable id; only ever sent in the session cookie. */
  id: text('id').primaryKey(),
  email: text('email').notNull(),
  createdAt: instant('created_at').notNull(),
});
