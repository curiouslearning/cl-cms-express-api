import { pgTable, text } from 'drizzle-orm/pg-core';
import { instant } from '@/shared/db/columns';

/** Signed-in browser sessions. */
export const sessionsTable = pgTable('sessions', {
  /** Opaque, unguessable id; only ever sent in the session cookie. */
  id: text('id').primaryKey(),
  email: text('email').notNull(),
  createdAt: instant('created_at').notNull(),
  /** The signed-in user's display name, from the identity provider (spec 012); null for mock sign-in. */
  name: text('name'),
  /** The signed-in user's picture URL, from the identity provider (spec 012); null for mock sign-in. */
  picture: text('picture'),
  /** When the session ends (spec 070): moved to 14 days ahead as it is used; null = `created_at` + 14 days (rows the
   *  previous image wrote). */
  expiresAt: instant('expires_at'),
});
