import { sql } from 'drizzle-orm';
import { bigserial, check, index, integer, json, pgTable, text } from 'drizzle-orm/pg-core';
import { instant } from '@/shared/db/columns';
import type { AccessChange } from '@/shared/http/stored';
import type { AuditKind, AuditManifestRef, AuditOutcome, AuditReason, AuditVia } from './audit-log.types';

/**
 * The audit log (Git Issue #63): one row per Publish, rollback, promote, demote or other change (#118), append-only (no route or repository
 * method updates or deletes a row). No foreign keys.
 */
export const auditEntriesTable = pgTable(
  'audit_entries',
  {
    id: text('id').primaryKey(),
    kind: text('kind').$type<AuditKind>().notNull(),
    outcome: text('outcome').$type<AuditOutcome>().notNull(),
    /** The acting feature's clock when the outcome was known. */
    at: instant('at').notNull(),
    /** The signed-in person: `users.id` and their email at the time. */
    actorUserId: text('actor_user_id').notNull(),
    actorEmail: text('actor_email').notNull(),
    /** The revision recorded; null when none was started (and for promote and demote). */
    revision: integer('revision'),
    /** The revision a rollback put back; null otherwise. */
    rollbackOf: integer('rollback_of'),
    /** The language codes of the files sent, in file order. */
    languages: json('languages').$type<string[]>().notNull(),
    /** The manifest and manifest version behind each language, when known. */
    manifests: json('manifests').$type<AuditManifestRef[]>().notNull(),
    /** Failed only: the code and message the caller got. */
    reason: json('reason').$type<AuditReason>(),
    /** `change` entries (#118): how, what and which records; null (records empty) for the other kinds. */
    via: text('via').$type<AuditVia>(),
    operation: text('operation'),
    path: text('path'),
    status: integer('status'),
    records: text('records').array().notNull().default(sql`'{}'::text[]`),
    tokenId: text('token_id'),
    /** A change of a person's role or review languages (#178), never their note or email; null for every other entry. */
    access: json('access').$type<AccessChange>(),
    /** Insertion order, for ties in the list order. */
    seq: bigserial('seq', { mode: 'number' }).notNull(),
  },
  (table) => [
    check('audit_entries_kind_check', sql`${table.kind} in ('publish', 'rollback', 'promote', 'demote', 'change')`),
    check('audit_entries_outcome_check', sql`${table.outcome} in ('succeeded', 'failed', 'refused')`),
    index('audit_entries_at').on(table.at),
    // A record's history (`?record=`, #118).
    index('audit_entries_records').using('gin', table.records),
  ],
);
