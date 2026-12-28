import { z } from 'zod';
import { ConflictError } from '@/shared/http/errors';
import { uiTextFacts } from '../../library.facts';
import { placeholderProblem, UI_TEXT_SOURCE_LANGUAGE } from '../../library.uitexts.service';
import { uiTextFields } from '../../library.validation';
import { invalidField, type LibraryToolDeps } from '../library.tool-support';
import { defineAdapter } from './adapter';

const SOURCE = UI_TEXT_SOURCE_LANGUAGE;

const uiKey = uiTextFields.uiKey.describe(
  'The app\'s key of the string, for example "common.tryAgain". Its English must exist: the English comes from the app\'s file, imported on the UI text page.',
);
const text = uiTextFields.text.describe(
  'The string exactly as the app shows it, spaces at the start or end included; 1 to 1000 characters. A translation keeps every {placeholder} of the English and adds none.',
);

const view = {
  id: z.string(),
  languageCode: z.string(),
  uiKey: z.string(),
  text: z.string(),
  sourceText: z.string().nullable(),
  state: z.enum(['draft', 'outOfDate', 'approved']).nullable(),
  approvedAt: z.string().nullable(),
  approvedBy: z.string().nullable(),
  hasAudio: z.boolean(),
  createdAt: z.string(),
  updatedAt: z.string(),
};

/**
 * A string of the parent app's interface (Git Issue #43, piece 3): English from the app's file, translations made from
 * it. Writes through the service keep every rule of the UI text page; the bulk write makes a new or reworded
 * translation a draft made from the English as it is now (finding 10), and refuses English (PIN P22).
 */
export const uiTextAdapter = ({ library, upsert: batch }: Pick<LibraryToolDeps, 'library' | 'upsert'>) => {
  /** The English of every app key. */
  const english = async (): Promise<Map<string, string>> => new Map((await library.uiTexts.list(SOURCE)).map((row) => [row.uiKey, row.text]));

  return defineAdapter({
    type: 'ui_text',
    createFields: { uiKey, text },
    updateFields: { text: text.optional() },
    viewFields: view,
    create: async (_ctx, language, input) => {
      const created = await library.uiTexts.create({ languageCode: language, uiKey: input.uiKey, text: input.text });
      return { id: created.id, view: created };
    },
    update: (_ctx, { id }, input) => library.uiTexts.update(id, input.text === undefined ? {} : { text: input.text }),
    remove: async (_ctx, id) => {
      await library.uiTextMedia.deleteAsset(id);
    },
    upsert: {
      itemFields: { uiKey, text },
      keyField: 'uiKey',
      fieldsOf: (item) => ({ uiKey: item['uiKey'], text: item['text'] }),
      check: async (language, items) => {
        if (language === SOURCE) {
          throw invalidField('language', "English UI text comes from the app's file: import it on the UI text page (library_create_asset adds one English string)");
        }
        const sources = await english();
        const reasons = new Map<number, string>();
        for (const [index, item] of items) {
          const key = item['uiKey'] as string;
          const source = sources.get(key);
          if (source === undefined) reasons.set(index, `"${key}" has no English string; import the app's English file first`);
          else {
            const problem = placeholderProblem(item['text'] as string, source);
            if (problem !== undefined) reasons.set(index, problem);
          }
        }
        return reasons;
      },
      existing: async (language) =>
        new Map((await library.uiTexts.list(language)).map((row) => [row.uiKey, { id: row.id, fields: { uiKey: row.uiKey, text: row.text }, references: [] }])),
      lockExisting: (unit, ids) => batch.uiTexts.lockMany(ids, unit),
      writeAssets: async (unit, language, creates, updates) => {
        const at = batch.now();
        const sources = await english();
        const sourceOf = (key: string): string => {
          const source = sources.get(key);
          if (source === undefined) throw new ConflictError(`The English of "${key}" was deleted meanwhile; run the dry run again`);
          return source;
        };
        const rows = creates.map((c) => {
          const key = c.fields['uiKey'] as string;
          return {
            id: batch.generateId(),
            languageCode: language,
            uiKey: key,
            text: c.fields['text'] as string,
            position: null,
            sourceText: sourceOf(key),
            approvedAt: null,
            approvedBy: null,
            audioKey: null,
            audioType: null,
            audioFingerprint: null,
            audioBytes: null,
            createdAt: at,
            updatedAt: at,
          };
        });
        await batch.uiTexts.insertMany(rows, unit);
        const current = new Map((await batch.uiTexts.findMany(updates.map((u) => u.id), unit)).map((row) => [row.id, row]));
        await batch.uiTexts.updateMany(
          updates.map((u) => {
            const row = current.get(u.id);
            if (!row) throw new ConflictError('A UI text of the plan was deleted meanwhile; run the dry run again');
            // A reworded translation is a draft again, made from the English as it is now.
            return { id: u.id, patch: { text: u.fields['text'] as string, sourceText: sourceOf(row.uiKey), approvedAt: null, approvedBy: null, updatedAt: at } };
          }),
          unit,
        );
        return rows.map((row) => row.id);
      },
      registryFacts: async (unit, ids) => (await batch.uiTexts.findMany(ids, unit)).map((row) => ({ id: row.id, languageCode: row.languageCode, ...uiTextFacts(row) })),
    },
    audio: {
      set: async (ctx, { id }, soundId, file, note) => {
        if (soundId !== undefined) throw invalidField('soundId', 'Only a grapheme has sounds: do not give "soundId"');
        await library.uiTextMedia.putAudio(id, file, ctx.user, note);
      },
      remove: async (_ctx, { id }, soundId) => {
        if (soundId !== undefined) throw invalidField('soundId', 'Only a grapheme has sounds: do not give "soundId"');
        await library.uiTextMedia.deleteAudio(id);
      },
    },
  });
};
