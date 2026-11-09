import { z } from 'zod';
import { phonicsFields } from '@/features/phonics';
import type { LibraryToolDeps } from '../library.tool-support';
import { defineAdapter } from './adapter';

const label = phonicsFields.phonemeLabel.describe('The phoneme label, for example "sh" or "/k/". Unique in the language.');
const ipa = phonicsFields.ipa.describe('IPA transcription; null or empty for none.');

/** A phoneme: a sound of the language, named by its label. */
export const phonemeAdapter = ({ phonics, upsert: batch }: Pick<LibraryToolDeps, 'phonics' | 'upsert'>) =>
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
    upsert: {
      itemFields: { label, ipa: ipa.optional() },
      keyField: 'label',
      fieldsOf: (item) => ({ label: item['label'], ipa: item['ipa'] ?? null }),
      existing: async (language) =>
        new Map((await phonics.listPhonemes(language)).map((p) => [p.label, { id: p.id, fields: { label: p.label, ipa: p.ipa }, references: [] }])),
      lockExisting: (unit, ids) => batch.phonics.lockAssets(unit, 'phoneme', ids),
      writeAssets: async (unit, language, creates, updates) => {
        const ids = await batch.phonics.insertPhonemes(unit, language, creates.map((c) => ({ label: c.fields['label'] as string, ipa: c.fields['ipa'] as string | null })));
        await batch.phonics.updatePhonemes(unit, updates.map((u) => ({ id: u.id, ...(u.fields['ipa'] === undefined ? {} : { ipa: u.fields['ipa'] as string | null }) })));
        return ids;
      },
      registryFacts: (unit, ids) => batch.phonics.registryFacts(unit, ids),
    },
  });
