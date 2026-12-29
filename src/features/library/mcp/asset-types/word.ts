import { z } from 'zod';
import { normalizeTags, phonicsFields } from '@/features/phonics';
import { invalidField, type LibraryToolDeps } from '../library.tool-support';
import { referenceErrors, type ReferenceResolver } from '../library.references';
import { defineAdapter } from './adapter';
import { toolSoundSchema, toToolWord } from './sounds';

const text = phonicsFields.wordText.describe('The word. Unique in the language.');
const gloss = phonicsFields.gloss.describe('The meaning; null or empty for none.');
const tags = phonicsFields.tags.describe('Up to 20 unique labels.');

const segment = z
  .union([
    z.string().trim().min(1).max(100),
    z.object({ grapheme: z.string().trim().min(1).max(100), phoneme: z.string().trim().min(1).max(100).optional() }).strict(),
  ])
  .describe('A sound id, a grapheme (id or text; its only sound), or { "grapheme": "th", "phoneme": "ð" } when the grapheme has several sounds.');
const segments = z.array(segment).max(100).describe('The word as an ordered list of sounds (at most 100), in logical reading order: first sound first, never reversed for right-to-left scripts. A sound may repeat.');

/** The sound id of every segment, resolved in one batch; the first reference that does not resolve is a VALIDATION error. */
async function soundIdsOf(resolver: ReferenceResolver, language: string, list: readonly unknown[]): Promise<string[]> {
  const resolved = await resolver.resolveAll(language, list.map((value) => ({ slot: 'word.segment', value })));
  const failures = resolved.flatMap((resolution, index) => (resolution.kind === 'resolved' ? [] : [{ path: ['segments', index], resolution }]));
  if (failures.length > 0) throw referenceErrors(failures);
  return resolved.flatMap((resolution) => (resolution.kind === 'resolved' ? [resolution.id] : []));
}

/** A word: text, gloss, tags and segments. Segments are named in any form the resolver accepts and stored as sound ids. */
export const wordAdapter = ({ phonics, upsert: batch }: Pick<LibraryToolDeps, 'phonics' | 'upsert'>, resolver: ReferenceResolver) =>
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
      audioUrl: z.string().nullable(),
      segments: z.array(z.object({ position: z.number(), sound: toolSoundSchema })),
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
      return { id: created.id, view: toToolWord(created, ctx.publicBase) };
    },
    update: async (ctx, { id, language }, input) =>
      toToolWord(await phonics.updateWord(
        id,
        {
          ...(input.text === undefined ? {} : { text: input.text }),
          ...(input.segments === undefined ? {} : { segments: await soundIdsOf(resolver, language, input.segments) }),
          ...(input.gloss === undefined ? {} : { gloss: input.gloss }),
          ...(input.tags === undefined ? {} : { tags: input.tags }),
        },
        ctx.publicBase,
      ), ctx.publicBase),
    remove: (ctx, id) => phonics.removeWord(id, ctx.user),
    upsert: {
      itemFields: { text, segments, gloss: gloss.optional(), tags: tags.optional() },
      keyField: 'text',
      references: { field: 'segments', slot: 'word.segment', mode: 'replace' },
      // Tags are stored as null when empty: both sides are compared as the service stores them.
      normalizeField: (name, value) => (name === 'tags' ? normalizeTags(value as string[] | null | undefined) : value),
      fieldsOf: (item) => ({ text: item['text'], gloss: item['gloss'] ?? null, tags: item['tags'] ?? [] }),
      existing: async (language) =>
        new Map(
          (await phonics.listWords(language, '')).map((w) => [w.text, { id: w.id, fields: { text: w.text, gloss: w.gloss, tags: w.tags }, references: w.segments.map((s) => s.sound.id) }]),
        ),
      lockExisting: (unit, ids) => batch.phonics.lockAssets(unit, 'word', ids),
      writeAssets: async (unit, language, creates, updates) => {
        const ids = await batch.phonics.insertWords(unit, language, creates.map((c) => ({ text: c.fields['text'] as string, gloss: c.fields['gloss'] as string | null, tags: c.fields['tags'] as string[] })));
        await batch.phonics.updateWords(
          unit,
          updates.map((u) => ({
            id: u.id,
            ...(u.fields['gloss'] === undefined ? {} : { gloss: u.fields['gloss'] as string | null }),
            ...(u.fields['tags'] === undefined ? {} : { tags: u.fields['tags'] as string[] }),
          })),
        );
        return ids;
      },
      writeDependents: (unit, creates, updates) =>
        batch.phonics.setWordSegments(unit, [...creates, ...updates.filter((u) => u.referencesChanged === true)].map((w) => ({ wordId: w.id, soundIds: w.references }))),
      registryFacts: (unit, ids) => batch.phonics.registryFacts(unit, ids),
    },
    audio: {
      set: async (ctx, { id }, soundId, file, note) => {
        if (soundId !== undefined) throw invalidField('soundId', 'A word has one audio file: do not give "soundId"');
        await phonics.setWordAudio(id, file, ctx.publicBase, ctx.user, note);
      },
      remove: async (ctx, { id }, soundId) => {
        if (soundId !== undefined) throw invalidField('soundId', 'A word has one audio file: do not give "soundId"');
        await phonics.removeWordAudio(id, ctx.user);
      },
    },
  });
