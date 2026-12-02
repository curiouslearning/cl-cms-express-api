import { z } from 'zod';
import { contentSlugSchema } from '@/features/engines';
import { languageCodeParamsSchema } from '@/features/languages';

/** `/:engine`: the engines feature's strict slug rule. */
export const engineParamsSchema = z.object({ engine: contentSlugSchema });

/** `/:engine/languages/:code`: the language code is parsed as the languages feature parses it. */
export const languageTierParamsSchema = engineParamsSchema.extend(languageCodeParamsSchema.shape);

/** `?book=`: the book of a book player's lang tier; absent for a game's. */
export const languageTierQuerySchema = z.object({ book: contentSlugSchema.optional() });

export type LanguageTierQuery = z.infer<typeof languageTierQuerySchema>;
