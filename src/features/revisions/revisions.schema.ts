import { sql } from 'drizzle-orm';
import { check, integer, json, pgTable, text, uniqueIndex } from 'drizzle-orm/pg-core';
import { instant } from '@/shared/db/columns';
import type { RevisionError, RevisionFile, RevisionManifestRef, RevisionProvenance, RevisionState, RevisionSummary, RevisionWarning } from './revisions.types';

/**
 * One row per publish attempt (spec 032, CLT-209). The number orders rows; at most one row is `running` (the partial
 * unique index is the publish lock). No foreign keys.
 */
export const revisionsTable = pgTable(
  'revisions',
  {
    number: integer('number').primaryKey(),
    state: text('state').$type<RevisionState>().notNull(),
    /** The editor's email (Q-b: no name). */
    startedBy: text('started_by').notNull(),
    /** The content bucket written to: the GCS bucket name, `local` or `memory` (research R12). */
    bucket: text('bucket').notNull(),
    startedAt: instant('started_at').notNull(),
    finishedAt: instant('finished_at'),
    /** The generated files in write order; null until generated. */
    files: json('files').$type<RevisionFile[]>(),
    summary: json('summary').$type<RevisionSummary>(),
    warnings: json('warnings').$type<RevisionWarning[]>().notNull().default([]),
    error: json('error').$type<RevisionError>(),
    /** The revision this one put back (spec 036, CLT-220); null for a publish. No foreign key. */
    rollbackOf: integer('rollback_of'),
    /** The manifest and manifest version behind each language file (#121), in file order; null before #121. */
    manifests: json('manifests').$type<RevisionManifestRef[]>(),
    /**
     * What each language file was made from (Git Issue #58), in file order; a language it could not be worked out for is
     * left out. Null: not recorded (a revision from before #58, or one that was not published).
     */
    provenance: json('provenance').$type<RevisionProvenance[]>(),
  },
  (table) => [
    check('revisions_state_check', sql`${table.state} in ('running', 'published', 'failed')`),
    uniqueIndex('revisions_one_running').on(table.state).where(sql`${table.state} = 'running'`),
  ],
);
