import { sql } from 'drizzle-orm';
import { index, pgTable, text, uniqueIndex } from 'drizzle-orm/pg-core';
import type { Role } from '@/shared/auth/auth';
import { instant } from '@/shared/db/columns';

/**
 * The CMS users. Emails are stored lower-cased (the service lower-cases them). A removed user is deactivated, never
 * deleted, so their id stays resolvable (spec 037-user-ids).
 */
export const usersTable = pgTable(
  'users',
  {
    email: text('email').primaryKey(),
    /**
     * Stable user id, a UUID the app generates. The database default fills rows the migration found and rows the
     * previous image inserts without one (expand/contract, research R1).
     */
    id: text('id').notNull().default(sql`gen_random_uuid()::text`),
    role: text('role').$type<Role>().notNull(),
    note: text('note'),
    /** An email (the `*_by` columns move to user ids in CLT-183). */
    addedBy: text('added_by'),
    /** A manifest id; kept consistent by the services, like the mock (no foreign key). */
    autoAddManifest: text('auto_add_manifest'),
    /** When the current allowlist entry was added (re-adding a removed user sets it again). */
    createdAt: instant('created_at').notNull(),
    /** Null while the user is active (on the allowlist). */
    deactivatedAt: instant('deactivated_at'),
    /** The user id of the admin who removed them; null while active. */
    deactivatedBy: text('deactivated_by'),
  },
  (table) => [
    index('users_auto_add_manifest_idx').on(table.autoAddManifest),
    uniqueIndex('users_id_unique').on(table.id),
  ],
);
