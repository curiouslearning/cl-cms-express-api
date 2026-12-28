import { z } from 'zod';
import { libraryFields } from '../../library.validation';
import { sentenceFacts } from '../../library.facts';
import { invalidField, type LibraryToolDeps } from '../library.tool-support';
import { defineAdapter } from './adapter';

const text = libraryFields.sentenceText.describe('The sentence, 1 to 500 characters. Unique in the language.');
const gloss = libraryFields.gloss.describe('A translation or meaning; null or empty for none.');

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
export const sentenceAdapter = ({ library, upsert: batch }: Pick<LibraryToolDeps, 'library' | 'upsert'>) =>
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
    remove: async (ctx, id) => {
      await library.sentenceMedia.deleteAsset(id, ctx.user);
    },
    upsert: {
      itemFields: { text, gloss: gloss.optional() },
      keyField: 'text',
      fieldsOf: (item) => ({ text: item['text'], gloss: item['gloss'] ?? null }),
      existing: async (language) => new Map((await library.sentences.list(language)).map((s) => [s.text, { id: s.id, fields: { text: s.text, gloss: s.gloss }, references: [] }])),
      lockExisting: (unit, ids) => batch.sentences.lockMany(ids, unit),
      writeAssets: async (unit, language, creates, updates) => {
        const at = batch.now();
        const rows = creates.map((c) => ({ id: batch.generateId(), languageCode: language, text: c.fields['text'] as string, gloss: c.fields['gloss'] as string | null, audioKey: null, audioType: null, audioFingerprint: null, audioBytes: null, createdAt: at, updatedAt: at }));
        await batch.sentences.insertMany(rows, unit);
        await batch.sentences.updateMany(updates.map((u) => ({ id: u.id, patch: { ...(u.fields['gloss'] === undefined ? {} : { gloss: u.fields['gloss'] as string | null }), updatedAt: at } })), unit);
        return rows.map((row) => row.id);
      },
      registryFacts: async (unit, ids) => (await batch.sentences.findMany(ids, unit)).map((row) => ({ id: row.id, languageCode: row.languageCode, ...sentenceFacts(row) })),
    },
    audio: {
      set: async (ctx, { id }, soundId, file, note) => {
        if (soundId !== undefined) throw invalidField('soundId', 'Only a grapheme has sounds: do not give "soundId"');
        await library.sentenceMedia.putAudio(id, file, ctx.user, note);
      },
      remove: async (ctx, { id }, soundId) => {
        if (soundId !== undefined) throw invalidField('soundId', 'Only a grapheme has sounds: do not give "soundId"');
        await library.sentenceMedia.deleteAudio(id, ctx.user);
      },
    },
  });
