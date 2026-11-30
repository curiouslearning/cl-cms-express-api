import { z } from 'zod';
import { TYPED_TEXT } from '@/features/mcp';
import { ORIENTATIONS } from '../engines.types';
import { contentSlugSchema, reserveCoreSlugRequestSchema, reserveEngineSlugSchema } from '../engines.validation';

const PERMANENT = 'A slug can never be renamed, deleted or reused, so check the list first.';

const engineSlug = contentSlugSchema.describe(
  'The engine slug, as engines_list gives it (lowercase letters, digits and hyphens, e.g. "ftm" or "crwp").',
);

const confirmed = reserveEngineSlugSchema.shape.confirmed.describe(
  `Must be true: confirms that the slug is permanent. ${PERMANENT}`,
);

const orientation = z.enum(ORIENTATIONS).describe('Screen orientation of the engine\'s apps: "portrait", "landscape" or "auto".');

const cacheable = z.boolean().describe("Whether devices may cache this engine's packs (default true).");

/** One engine, as `GET /api/engines/:slug` answers it. */
export const engineOutputSchema = z.object({
  slug: z.string().describe('The engine slug: what every other tool takes as "slug" or "engineSlug". It never changes.'),
  title: z.string().describe(`The engine's title, set by its first upload. ${TYPED_TEXT}`),
  urlTemplate: z
    .string()
    .describe(`The app URL, with {lang} (and {book} for an engine with books) filled in per app; set by the engine's first upload. ${TYPED_TEXT}`),
  userType: z.string().describe(`Set by the engine's first upload. ${TYPED_TEXT}`),
  hasCoreLevel: z
    .boolean()
    .describe('True for a three-tier engine (engine, then books, then language packs); false for a two-tier one (engine, then language packs).'),
  orientation,
  cacheable,
  createdAt: z.string(),
});

/** One book (core) of a three-tier engine, as `GET /api/engines/:slug/cores` lists it. */
const coreOutputSchema = z.object({
  engineSlug: z.string(),
  slug: z.string().describe('The book slug.'),
  title: z.string().describe(`The book's title, set by its first upload. ${TYPED_TEXT}`),
  createdAt: z.string(),
});

// PIN P10: `createdBy` is the email of whoever reserved the slug, shown to any token, as REST shows it to any
// signed-in caller (the same token included).
const createdBy = z.string().nullable().describe('The email of whoever reserved the slug; null for slugs that predate the record.');

/** A reserved engine slug, as `GET /api/engine-slugs/:slug` answers it. */
export const engineSlugOutputSchema = z.object({
  slug: z.string(),
  createdBy,
  createdAt: z.string(),
  initialized: z.boolean().describe("True once an engine ZIP has been uploaded under this slug (through REST: there is no upload tool)."),
  engine: engineOutputSchema.nullable().describe('The engine once initialized; null before its first upload.'),
});

/** A reserved book slug, as `GET /api/core-slugs/:engineSlug/:slug` answers it. */
export const coreSlugOutputSchema = z.object({
  engineSlug: z.string(),
  slug: z.string().describe('The book slug.'),
  createdBy,
  createdAt: z.string(),
});

export const noInput = z.object({}).strict();

export const engineSlugInput = z.object({ slug: engineSlug }).strict();

/** The REST patch body plus the engine to change. Built from its parts: the REST schema's "at least one" check is kept. */
export const updateEngineInput = z
  .object({ slug: engineSlug, orientation: orientation.optional(), cacheable: cacheable.optional() })
  .strict()
  .refine((input) => input.orientation !== undefined || input.cacheable !== undefined, {
    message: 'At least one of orientation or cacheable',
  });

export const reserveEngineSlugInput = reserveEngineSlugSchema
  .extend({ slug: contentSlugSchema.describe(`The new engine slug: lowercase letters, digits and hyphens. ${PERMANENT}`), confirmed })
  .strict();

export const listCoreSlugsInput = z
  .object({ engineSlug: engineSlug.optional().describe('Only the book slugs of this engine. Leave it out for every engine.') })
  .strict();

export const reserveCoreSlugInput = reserveCoreSlugRequestSchema
  .extend({
    engineSlug: engineSlug.describe('The engine the book belongs to: an initialized engine with books (hasCoreLevel true).'),
    slug: contentSlugSchema.describe(`The new book slug: lowercase letters, digits and hyphens. ${PERMANENT}`),
    confirmed,
  })
  .strict();

export const enginesOutput = z.object({ engines: z.array(engineOutputSchema) });
export const coresOutput = z.object({ cores: z.array(coreOutputSchema) });
export const engineSlugsOutput = z.object({ engineSlugs: z.array(engineSlugOutputSchema) });
export const coreSlugsOutput = z.object({ coreSlugs: z.array(coreSlugOutputSchema) });
