import { z } from 'zod';
import { invalidField, type LibraryToolDeps } from '../library.tool-support';
import { defineAdapter } from './adapter';

const text = z.string().normalize('NFC').trim().min(1, 'Text is required').max(500).describe('The sentence, 1 to 500 characters. Unique in the language.');
const gloss = z
  .string()
  .normalize('NFC')
  .trim()
  .max(500)
  .nullable()
  .transform((value) => (value === '' ? null : value))
  .describe('A translation or meaning; null or empty for none.');

const view = {
  id: z.string(),
  languageCode: z.string(),
  text: z.string(),
  gloss: z.string().nullable(),
  hasAudio: z.boolean(),
  createdAt: z.string(),
  updatedAt: z.string(),
};

/** A sentence: text, an optional gloss and optional audio. */
export const sentenceAdapter = ({ library }: Pick<LibraryToolDeps, 'library'>) =>
  defineAdapter({
    type: 'sentence',
    createFields: { text, gloss: gloss.optional() },
    updateFields: { text: text.optional(), gloss: gloss.optional() },
    viewFields: view,
    create: async (_ctx, language, input) => {
      const created = await library.sentences.create({ languageCode: language, text: input.text, ...(input.gloss === undefined ? {} : { gloss: input.gloss }) });
      return { id: created.id, view: created };
    },
    update: (_ctx, { id }, input) =>
      library.sentences.update(id, { ...(input.text === undefined ? {} : { text: input.text }), ...(input.gloss === undefined ? {} : { gloss: input.gloss }) }),
    remove: async (_ctx, id) => {
      await library.sentenceMedia.deleteAsset(id);
    },
    audio: {
      set: async (_ctx, { id }, soundId, file) => {
        if (soundId !== undefined) throw invalidField('soundId', 'Only a grapheme has sounds: do not give "soundId"');
        await library.sentenceMedia.putAudio(id, file);
      },
      remove: async (_ctx, { id }, soundId) => {
        if (soundId !== undefined) throw invalidField('soundId', 'Only a grapheme has sounds: do not give "soundId"');
        await library.sentenceMedia.deleteAudio(id);
      },
    },
  });
