import { sql } from 'drizzle-orm';
import { bigserial, check, index, integer, pgTable, primaryKey, text, unique } from 'drizzle-orm/pg-core';
import { instant } from '@/shared/db/columns';
import type { GroupStatus } from './groups.types';

/**
 * Groups (Git Issue #65, data-model.md): a named audience with a permanent code. No row is ever deleted, so a code is
 * never given to a second group. Nobody's membership is stored (R-43).
 */
export const groupsTable = pgTable(
  'groups',
  {
    id: text('id').primaryKey(),
    code: text('code').notNull(),
    name: text('name').notNull(),
    description: text('description').notNull().default(''),
    status: text('status').$type<GroupStatus>().notNull().default('open'),
    /** +1 per change that changes something. */
    version: integer('version').notNull().default(1),
    createdAt: instant('created_at').notNull(),
    createdBy: text('created_by').notNull(),
    updatedAt: instant('updated_at').notNull(),
    updatedBy: text('updated_by').notNull(),
    /** Insertion order, for ties in the list order. */
    seq: bigserial('seq', { mode: 'number' }).notNull(),
  },
  (table) => [unique('groups_code_unique').on(table.code), check('groups_status_check', sql`${table.status} in ('open', 'closed')`)],
);

/** The manifest a group gets for a language: at most one per language (the primary key). No foreign keys. */
export const groupManifestsTable = pgTable(
  'group_manifests',
  {
    groupId: text('group_id').notNull(),
    /** The manifest's language, which never changes. */
    langCode: text('lang_code').notNull(),
    manifestId: text('manifest_id').notNull(),
    givenAt: instant('given_at').notNull(),
    givenBy: text('given_by').notNull(),
  },
  (table) => [primaryKey({ columns: [table.groupId, table.langCode] }), index('group_manifests_manifest').on(table.manifestId)],
);
