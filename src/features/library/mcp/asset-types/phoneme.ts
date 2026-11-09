import { z } from 'zod';
import type { LibraryToolDeps } from '../library.tool-support';
import { defineAdapter } from './adapter';

const label = z.string().normalize('NFC').trim().min(1, 'Label is required').max(100).describe('The phoneme label, for example "sh" or "/k/". Unique in the language.');
const ipa = z
  .string()
  .normalize('NFC')
  .trim()
  .max(100)
  .nullable()
  .transform((value) => (value === '' ? null : value))
  .describe('IPA transcription; null or empty for none.');

/** A phoneme: a sound of the language, named by its label. */
export const phonemeAdapter = ({ phonics }: Pick<LibraryToolDeps, 'phonics'>) =>
  defineAdapter({
    type: 'phoneme',
    createFields: { label, ipa: ipa.optional() },
    updateFields: { label: label.optional(), ipa: ipa.optional() },
    viewFields: { id: z.string(), languageCode: z.string(), label: z.string(), ipa: z.string().nullable() },
    create: async (_ctx, language, input) => {
      const created = await phonics.createPhoneme({ languageCode: language, label: input.label, ...(input.ipa === undefined ? {} : { ipa: input.ipa }) });
      return { id: created.id, view: created };
    },
    update: (_ctx, { id }, input) => phonics.updatePhoneme(id, { ...(input.label === undefined ? {} : { label: input.label }), ...(input.ipa === undefined ? {} : { ipa: input.ipa }) }),
    remove: (_ctx, id) => phonics.deletePhoneme(id),
  });
