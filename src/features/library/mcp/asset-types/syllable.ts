import { z } from 'zod';
import { libraryFields } from '../../library.validation';
import { syllableFacts } from '../../library.facts';
import { invalidField, type LibraryToolDeps } from '../library.tool-support';
import { defineAdapter } from './adapter';

const text = libraryFields.syllableText.describe('The syllable, 1 to 100 characters. Unique in the language.');

const view = {
  id: z.string(),
  languageCode: z.string(),
  text: z.string(),
  hasAudio: z.boolean(),
  createdAt: z.string(),
  updatedAt: z.string(),
};

/** A syllable: text and optional audio, no composition. */
export const syllableAdapter = ({ library, upsert: batch }: Pick<LibraryToolDeps, 'library' | 'upsert'>) =>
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
    remove: async (ctx, id) => {
      await library.syllableMedia.deleteAsset(id, ctx.user);
    },
    upsert: {
      itemFields: { text },
      keyField: 'text',
      fieldsOf: (item) => ({ text: item['text'] }),
      existing: async (language) => new Map((await library.syllables.list(language)).map((s) => [s.text, { id: s.id, fields: { text: s.text }, references: [] }])),
      lockExisting: (unit, ids) => batch.syllables.lockMany(ids, unit),
      writeAssets: async (unit, language, creates) => {
        const at = batch.now();
        const rows = creates.map((c) => ({ id: batch.generateId(), languageCode: language, text: c.fields['text'] as string, audioKey: null, audioType: null, audioFingerprint: null, audioBytes: null, createdAt: at, updatedAt: at }));
        await batch.syllables.insertMany(rows, unit);
        return rows.map((row) => row.id);
      },
      registryFacts: async (unit, ids) => (await batch.syllables.findMany(ids, unit)).map((row) => ({ id: row.id, languageCode: row.languageCode, ...syllableFacts(row) })),
    },
    audio: {
      set: async (ctx, { id }, soundId, file, note) => {
        if (soundId !== undefined) throw invalidField('soundId', 'Only a grapheme has sounds: do not give "soundId"');
        await library.syllableMedia.putAudio(id, file, ctx.user, note);
      },
      remove: async (ctx, { id }, soundId) => {
        if (soundId !== undefined) throw invalidField('soundId', 'Only a grapheme has sounds: do not give "soundId"');
        await library.syllableMedia.deleteAudio(id, ctx.user);
      },
    },
  });
