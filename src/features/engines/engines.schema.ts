import { bigserial, boolean, pgTable, primaryKey, text } from 'drizzle-orm/pg-core';
import { instant } from '@/shared/db/columns';
import type { Orientation } from './engines.types';

export const enginesTable = pgTable('engines', {
  slug: text('slug').primaryKey(),
  title: text('title').notNull(),
  urlTemplate: text('url_template').notNull(),
  userType: text('user_type').notNull(),
  hasCoreLevel: boolean('has_core_level').notNull(),
  orientation: text('orientation').$type<Orientation>().notNull(),
  /** Whether devices may cache this engine's packs (spec 029); every engine starts cacheable. */
  cacheable: boolean('cacheable').notNull().default(true),
  createdAt: instant('created_at').notNull(),
});

export const coresTable = pgTable(
  'cores',
  {
    engineSlug: text('engine_slug').notNull(),
    slug: text('slug').notNull(),
    title: text('title').notNull(),
    createdAt: instant('created_at').notNull(),
    /** Insertion order: ties on slug keep the mock's order, and a replaced core moves to the end. */
    seq: bigserial('seq', { mode: 'number' }).notNull(),
  },
  (table) => [primaryKey({ columns: [table.engineSlug, table.slug] })],
);

export const engineSlugsTable = pgTable('engine_slugs', {
  slug: text('slug').primaryKey(),
  createdBy: text('created_by'),
  createdAt: instant('created_at').notNull(),
});

export const coreSlugsTable = pgTable(
  'core_slugs',
  {
    engineSlug: text('engine_slug').notNull(),
    slug: text('slug').notNull(),
    createdBy: text('created_by'),
    createdAt: instant('created_at').notNull(),
  },
  (table) => [primaryKey({ columns: [table.engineSlug, table.slug] })],
);
