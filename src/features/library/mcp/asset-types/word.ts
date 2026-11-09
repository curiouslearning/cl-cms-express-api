import { z } from 'zod';
import { invalidField, type LibraryToolDeps } from '../library.tool-support';
import { referenceError, type ReferenceResolver } from '../library.references';
import { defineAdapter } from './adapter';
import { phonicsSoundSchema } from './grapheme';

const text = z.string().normalize('NFC').trim().min(1, 'Text is required').max(100).describe('The word. Unique in the language.');
const gloss = z
  .string()
  .normalize('NFC')
  .trim()
  .max(500)
  .nullable()
  .transform((value) => (value === '' ? null : value))
  .describe('The meaning; null or empty for none.');
const tags = z
  .array(z.string().normalize('NFC').trim().min(1, 'A tag cannot be blank').max(40))
  .max(20)
  .refine((list) => new Set(list).size === list.length, 'Tags must be unique')
  .describe('Up to 20 unique labels.');

const segment = z
  .union([
    z.string().trim().min(1).max(100),
    z.object({ grapheme: z.string().trim().min(1).max(100), phoneme: z.string().trim().min(1).max(100).optional() }).strict(),
  ])
  .describe('A sound id, a grapheme (id or text; its only sound), or { "grapheme": "th", "phoneme": "ð" } when the grapheme has several sounds.');
const segments = z.array(segment).max(100).describe('The word as an ordered list of sounds (at most 100). A sound may repeat.');

/** The sound id of every segment, resolved in one batch; the first reference that does not resolve is a VALIDATION error. */
async function soundIdsOf(resolver: ReferenceResolver, language: string, list: readonly unknown[]): Promise<string[]> {
  const resolved = await resolver.resolveAll(language, list.map((value) => ({ slot: 'word.segment', value })));
  return resolved.map((resolution, index) => {
    if (resolution.kind === 'resolved') return resolution.id;
    throw referenceError(['segments', index], resolution);
  });
}

/** A word: text, gloss, tags and segments. Segments are named in any form the resolver accepts and stored as sound ids. */
export const wordAdapter = ({ phonics }: Pick<LibraryToolDeps, 'phonics'>, resolver: ReferenceResolver) =>
  defineAdapter({
    type: 'word',
    createFields: { text, segments, gloss: gloss.optional(), tags: tags.optional() },
    updateFields: { text: text.optional(), segments: segments.optional(), gloss: gloss.optional(), tags: tags.optional() },
    viewFields: {
      id: z.string(),
      languageCode: z.string(),
      text: z.string(),
      gloss: z.string().nullable(),
      tags: z.array(z.string()),
      hasAudio: z.boolean(),
      publicAudioUrl: z.string().nullable(),
      segments: z.array(z.object({ position: z.number(), sound: phonicsSoundSchema.extend({ graphemeText: z.string() }) })),
      createdAt: z.string(),
      updatedAt: z.string(),
    },
    create: async (ctx, language, input) => {
      const created = await phonics.createWord(
        {
          languageCode: language,
          text: input.text,
          segments: await soundIdsOf(resolver, language, input.segments),
          ...(input.gloss === undefined ? {} : { gloss: input.gloss }),
          ...(input.tags === undefined ? {} : { tags: input.tags }),
        },
        ctx.publicBase,
      );
      return { id: created.id, view: created };
    },
    update: async (ctx, { id, language }, input) =>
      phonics.updateWord(
        id,
        {
          ...(input.text === undefined ? {} : { text: input.text }),
          ...(input.segments === undefined ? {} : { segments: await soundIdsOf(resolver, language, input.segments) }),
          ...(input.gloss === undefined ? {} : { gloss: input.gloss }),
          ...(input.tags === undefined ? {} : { tags: input.tags }),
        },
        ctx.publicBase,
      ),
    remove: (_ctx, id) => phonics.removeWord(id),
    audio: {
      set: async (ctx, { id }, soundId, file) => {
        if (soundId !== undefined) throw invalidField('soundId', 'A word has one audio file: do not give "soundId"');
        await phonics.setWordAudio(id, file, ctx.publicBase);
      },
      remove: async (_ctx, { id }, soundId) => {
        if (soundId !== undefined) throw invalidField('soundId', 'A word has one audio file: do not give "soundId"');
        await phonics.removeWordAudio(id);
      },
    },
  });
