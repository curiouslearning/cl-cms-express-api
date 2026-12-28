import { z } from 'zod';
import { phonicsFields } from '@/features/phonics';
import { invalidField, type LibraryToolDeps } from '../library.tool-support';
import { defineAdapter } from './adapter';
import { toolSoundSchema, toToolGrapheme } from './sounds';

const text = phonicsFields.graphemeText.describe('The grapheme, for example "c" or "sh". Unique in the language.');
const notes = phonicsFields.graphemeNotes.describe('Free notes, up to 1000 characters.');

const requireSoundId = (soundId: string | undefined): string => {
  if (soundId === undefined) throw invalidField('soundId', 'Audio belongs to a sound of the grapheme: give "soundId" (library_get_asset lists detail.sounds[].id)');
  return soundId;
};

/** A grapheme: a written unit of the language. Its sounds are managed with the grapheme sound tools. */
export const graphemeAdapter = ({ phonics, upsert: batch }: Pick<LibraryToolDeps, 'phonics' | 'upsert'>) =>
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
      sounds: z.array(toolSoundSchema),
      createdAt: z.string(),
      updatedAt: z.string(),
    },
    create: async (ctx, language, input) => {
      const created = await phonics.createGrapheme({ languageCode: language, text: input.text, notes: input.notes }, ctx.publicBase);
      return { id: created.id, view: toToolGrapheme(created, ctx.publicBase) };
    },
    update: async (ctx, { id }, input) =>
      toToolGrapheme(await phonics.updateGrapheme(id, { ...(input.text === undefined ? {} : { text: input.text }), ...(input.notes === undefined ? {} : { notes: input.notes }) }, ctx.publicBase), ctx.publicBase),
    remove: (ctx, id) => phonics.removeGrapheme(id, ctx.user),
    upsert: {
      itemFields: {
        text,
        notes: notes.optional(),
        sounds: z.array(z.string().trim().min(1).max(100)).max(100).optional().describe('Phonemes (label or id) to add as sounds of the grapheme, in order. Sounds are only ever added.'),
      },
      keyField: 'text',
      references: { field: 'sounds', slot: 'grapheme.sound', mode: 'add' },
      fieldsOf: (item) => ({ text: item['text'], notes: item['notes'] ?? '' }),
      existing: async (language) =>
        new Map(
          (await phonics.listGraphemes(language, '')).map((g) => [g.text, { id: g.id, fields: { text: g.text, notes: g.notes }, references: g.sounds.map((s) => s.phoneme.id) }]),
        ),
      lockExisting: (unit, ids) => batch.phonics.lockAssets(unit, 'grapheme', ids),
      writeAssets: async (unit, language, creates, updates) => {
        const ids = await batch.phonics.insertGraphemes(unit, language, creates.map((c) => ({ text: c.fields['text'] as string, notes: c.fields['notes'] as string })));
        await batch.phonics.updateGraphemes(unit, updates.map((u) => ({ id: u.id, ...(u.fields['notes'] === undefined ? {} : { notes: u.fields['notes'] as string }) })));
        return ids;
      },
      writeDependents: async (unit, creates, updates) => {
        // New sounds go after the highest existing one (gaps stay), numbered from the rows the unit holds now.
        const next = await batch.phonics.nextSoundOrders(unit, updates.map((write) => write.id));
        const sounds = [...creates, ...updates].flatMap((write) =>
          [...new Set(write.references)].map((phonemeId, n) => ({ graphemeId: write.id, phonemeId, sortOrder: (next.get(write.id) ?? 0) + n })),
        );
        await batch.phonics.insertGraphemeSounds(unit, sounds);
      },
      registryFacts: (unit, ids) => batch.phonics.registryFacts(unit, ids),
    },
    // Audio belongs to a sound of the grapheme; the image to the grapheme.
    audio: {
      set: async (ctx, { id }, soundId, file, note) => {
        await phonics.setSoundAudio(id, requireSoundId(soundId), file, ctx.publicBase, ctx.user, note);
      },
      remove: async (ctx, { id }, soundId) => {
        await phonics.removeSoundAudio(id, requireSoundId(soundId), ctx.user);
      },
    },
    image: {
      set: async (ctx, { id }, soundId, file) => {
        if (soundId !== undefined) throw invalidField('soundId', 'An image belongs to the grapheme: do not give "soundId"');
        await phonics.setGraphemeImage(id, file, ctx.publicBase, ctx.user);
      },
      remove: async (ctx, { id }, soundId) => {
        if (soundId !== undefined) throw invalidField('soundId', 'An image belongs to the grapheme: do not give "soundId"');
        await phonics.removeGraphemeImage(id, ctx.user);
      },
    },
  });
