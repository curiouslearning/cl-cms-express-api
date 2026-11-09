import { z } from 'zod';
import type { LibraryToolDeps } from '../library.tool-support';
import { defineAdapter } from './adapter';

const text = z.string().normalize('NFC').trim().min(1, 'Text is required').max(100).describe('The grapheme, for example "c" or "sh". Unique in the language.');
const notes = z.string().normalize('NFC').trim().max(1000).describe('Free notes, up to 1000 characters.');

export const phonicsSoundSchema = z.object({
  id: z.string(),
  graphemeId: z.string(),
  phoneme: z.object({ id: z.string(), label: z.string(), ipa: z.string().nullable() }),
  hasAudio: z.boolean(),
  publicAudioUrl: z.string().nullable(),
  sortOrder: z.number(),
});

/** A grapheme: a written unit of the language. Its sounds are managed with the grapheme sound tools. */
export const graphemeAdapter = ({ phonics }: Pick<LibraryToolDeps, 'phonics'>) =>
  defineAdapter({
    type: 'grapheme',
    createFields: { text, notes: notes.default('') },
    updateFields: { text: text.optional(), notes: notes.optional() },
    viewFields: {
      id: z.string(),
      languageCode: z.string(),
      text: z.string(),
      notes: z.string(),
      hasImage: z.boolean(),
      sounds: z.array(phonicsSoundSchema),
      createdAt: z.string(),
      updatedAt: z.string(),
    },
    create: async (ctx, language, input) => {
      const created = await phonics.createGrapheme({ languageCode: language, text: input.text, notes: input.notes }, ctx.publicBase);
      return { id: created.id, view: created };
    },
    update: (ctx, { id }, input) =>
      phonics.updateGrapheme(id, { ...(input.text === undefined ? {} : { text: input.text }), ...(input.notes === undefined ? {} : { notes: input.notes }) }, ctx.publicBase),
    remove: (_ctx, id) => phonics.removeGrapheme(id),
  });
