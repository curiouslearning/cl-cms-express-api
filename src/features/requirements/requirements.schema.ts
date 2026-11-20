import { index, integer, json, pgTable, text, unique } from 'drizzle-orm/pg-core';
import { instant } from '@/shared/db/columns';
import type { Rule, SavedSource } from './requirements.types';

// POC (CLT-129). No foreign keys to engines or cores, like the rest of the API (spec 008): the service checks they
// exist. `core_slug` is '' for an engine's own list, else the book whose list it is (D2).

/** Saved requirement lists: one row per version, never changed once written (D3). */
export const engineRequirementVersionsTable = pgTable(
  'engine_requirement_versions',
  {
    id: text('id').primaryKey(),
    engineSlug: text('engine_slug').notNull(),
    coreSlug: text('core_slug').notNull().default(''),
    /** 1, 2, … per engine, and per book. */
    revision: integer('revision').notNull(),
    note: text('note').notNull(),
    rules: json('rules').$type<Rule[]>().notNull(),
    /** How the version was made. */
    source: text('source').$type<SavedSource>().notNull(),
    createdAt: instant('created_at').notNull(),
    /** Email of whoever saved, imported or uploaded it. */
    createdBy: text('created_by').notNull(),
  },
  (table) => [
    unique('engine_requirement_versions_scope_revision_unique').on(table.engineSlug, table.coreSlug, table.revision),
  ],
);

/** Insert-only log of activations (D3): the latest one per engine (and per book) is the active version. */
export const requirementActivationsTable = pgTable(
  'requirement_activations',
  {
    id: text('id').primaryKey(),
    engineSlug: text('engine_slug').notNull(),
    coreSlug: text('core_slug').notNull().default(''),
    versionId: text('version_id').notNull(),
    revision: integer('revision').notNull(),
    /** The version active before; null for the first activation. */
    previousRevision: integer('previous_revision'),
    activatedAt: instant('activated_at').notNull(),
    /** Email; `system` for versions activated by the migration. */
    activatedBy: text('activated_by').notNull(),
    /** Insertion order (ties of `activated_at`). */
    seq: integer('seq').generatedAlwaysAsIdentity().notNull(),
  },
  (table) => [index('requirement_activations_scope_idx').on(table.engineSlug, table.coreSlug)],
);
