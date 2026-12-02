import { z } from 'zod';

/** A document id: what a request may name (never a file name; the catalogue maps ids to files). */
export const DOCUMENT_ID = /^[a-z][a-z0-9-]{0,63}$/;

export const documentIdSchema = z.string().regex(DOCUMENT_ID, 'A document id is lowercase letters, digits and hyphens, starting with a letter');

export const documentParamsSchema = z.object({ id: documentIdSchema });

/** The front matter every document starts with (data-model.md): exactly these four keys. */
export const frontMatterSchema = z
  .object({
    id: documentIdSchema,
    title: z.string().min(1).max(200),
    version: z.string().regex(/^\d+\.\d+$/, 'version must be major.minor, for example 2.0'),
    updated: z.iso.date('updated must be a date, YYYY-MM-DD'),
  })
  .strict();

export type FrontMatter = z.infer<typeof frontMatterSchema>;
