import { z } from 'zod';
import type { LibraryToolDeps } from '../library.tool-support';
import { defineAdapter } from './adapter';

const text = z.string().normalize('NFC').trim().min(1, 'Text is required').max(100).describe('The syllable, 1 to 100 characters. Unique in the language.');

const view = {
  id: z.string(),
  languageCode: z.string(),
  text: z.string(),
  hasAudio: z.boolean(),
  createdAt: z.string(),
  updatedAt: z.string(),
};

/** A syllable: text and optional audio, no composition. */
export const syllableAdapter = ({ library }: Pick<LibraryToolDeps, 'library'>) =>
  defineAdapter({
    type: 'syllable',
    createFields: { text },
    updateFields: { text: text.optional() },
    viewFields: view,
    create: async (_ctx, language, input) => {
      const created = await library.syllables.create({ languageCode: language, text: input.text });
      return { id: created.id, view: created };
    },
    update: (_ctx, { id }, input) => library.syllables.update(id, input.text === undefined ? {} : { text: input.text }),
    remove: async (_ctx, id) => {
      await library.syllableMedia.deleteAsset(id);
    },
  });
