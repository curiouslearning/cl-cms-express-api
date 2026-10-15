import { index, pgTable, text } from 'drizzle-orm/pg-core';
import type { Role } from '@/shared/auth/auth';
import { instant } from '@/shared/db/columns';

/** The CMS allowlist. Emails are stored lower-cased (the service lower-cases them). */
export const usersTable = pgTable(
  'users',
  {
    email: text('email').primaryKey(),
    role: text('role').$type<Role>().notNull(),
    note: text('note'),
    addedBy: text('added_by'),
    /** A manifest id; kept consistent by the services, like the mock (no foreign key). */
    autoAddManifest: text('auto_add_manifest'),
    createdAt: instant('created_at').notNull(),
  },
  (table) => [index('users_auto_add_manifest_idx').on(table.autoAddManifest)],
);
