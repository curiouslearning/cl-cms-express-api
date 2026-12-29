import { defineTool, type ToolModule } from '@/features/mcp';
import {
  assetDetailSchema,
  assetRefSchema,
  listAssetsInputSchema,
  listAssetsOutputSchema,
  summaryInputSchema,
  summaryOutputSchema,
  uiTextsToTranslateInputSchema,
  uiTextsToTranslateOutputSchema,
  usagesOutputSchema,
} from './library.tool-schemas';
import { graphemeAdapter } from './asset-types/grapheme';
import { phonemeAdapter } from './asset-types/phoneme';
import { sentenceAdapter } from './asset-types/sentence';
import { syllableAdapter } from './asset-types/syllable';
import { uiTextAdapter } from './asset-types/ui-text';
import { wordAdapter } from './asset-types/word';
import { createLibraryReferenceResolver } from './library.references';
import { mediaTools } from './library.media-tools';
import { reviewTools } from './library.review-tools';
import { soundTools } from './library.sound-tools';
import { snapshotTools } from './library.snapshot-tools';
import { upsertTools } from './library.upsert-tools';
import { writeTools } from './library.write-tools';
import { detailWithAbsoluteUrls, requireLanguage, resolveAssetId, withAbsoluteUrl, type LibraryToolDeps } from './library.tool-support';

const READ = { readOnlyHint: true, destructiveHint: false, idempotentHint: true } as const;

/**
 * How to write a translation of the parent app's interface: the app's needs (placeholders, spaces, drafts) and the
 * wording rules of the parent app's UISPEC S8.8, as they apply to a translation.
 */
export const UI_TEXT_RULES =
  'Keep the {placeholders} of the English exactly: add none, and translate none (the app fills them in). Keep any space at the start or end. ' +
  'A string with a note keeps the shape the note names. Keys ending in _one and _other are the singular and plural of a count. ' +
  'Write as a parent speaks: short, plain everyday words in full sentences; no idioms, slang, jokes or abbreviations; nothing that only works in one culture; no gendered wording about the parent or child. ' +
  'Translate the meaning, not word for word, and keep it about as short as the English. ' +
  'Everything you write is saved as a draft: a person approves it in the CMS before the app uses it.';

/** The language library's tools (spec 021): called through the registry, backed by the service layer. */
export function libraryTools(deps: LibraryToolDeps): ToolModule {
  const { read } = deps.library;
  // Graphemes carry their sounds (and the phoneme of each), so one listing serves every segment form; the audio
  // URLs are not used here, so the base is empty.
  const resolver = createLibraryReferenceResolver({
    graphemes: (language) => deps.phonics.listGraphemes(language, ''),
    phonemes: (language) => deps.phonics.listPhonemes(language),
    syllables: (language) => deps.library.syllables.list(language),
    sentences: (language) => deps.library.sentences.list(language),
  });
  const adapters = [
    phonemeAdapter(deps),
    graphemeAdapter(deps),
    wordAdapter(deps, resolver),
    syllableAdapter(deps),
    sentenceAdapter(deps),
    uiTextAdapter(deps),
    ...(deps.extraAdapters ?? []),
  ];
  for (const { slot, form } of deps.extraReferenceForms ?? []) resolver.register(slot, form);
  return {
    tools: [
      defineTool({
        name: 'library_get_summary',
        title: 'Library summary',
        description:
          'Counts of every asset type (grapheme, phoneme, syllable, word, sentence, ui_text) in a language library, with how many lack audio (never a UI text: its recording is optional), and the id of the latest snapshot. Start here to see what a language has.',
        inputSchema: summaryInputSchema,
        outputSchema: summaryOutputSchema,
        annotations: READ,
        requires: 'read',
        handler: async (_ctx, input) => {
          await requireLanguage(deps, input.language);
          return read.summary(input.language);
        },
      }),
      defineTool({
        name: 'library_list_assets',
        title: 'List library assets',
        description:
          'A filtered, sorted, paged list of one asset type in a language: filter by text (q), word tag, audio state (missing or linked), whether a picture or recording waits for review (mediaDrafts: pending or none; each item counts them in pendingMediaDrafts), review state (review: notReviewed, aiChecked, nativeReviewed or problemFound) and whether an app uses it (any, none or an app id). Returns total, limit and offset for paging.',
        inputSchema: listAssetsInputSchema,
        outputSchema: listAssetsOutputSchema,
        annotations: READ,
        requires: 'read',
        handler: async (ctx, input) => {
          await requireLanguage(deps, input.language);
          const result = await read.list(input);
          return { ...result, items: result.items.map((item) => withAbsoluteUrl(ctx.publicBase, item)) };
        },
      }),
      defineTool({
        name: 'library_get_asset',
        title: 'Get a library asset',
        description:
          'One asset with its type-specific detail (a grapheme\'s sounds and notes, a word\'s segments, a phoneme\'s sounds) and where apps use it. Name it by id or by key, for example "sw.word.kitabu".',
        inputSchema: assetRefSchema,
        outputSchema: assetDetailSchema,
        annotations: READ,
        requires: 'read',
        handler: async (ctx, input) => detailWithAbsoluteUrls(ctx.publicBase, await read.detail(await resolveAssetId(deps, input))),
      }),
      defineTool({
        name: 'library_get_asset_usages',
        title: 'Where an asset is used',
        description:
          'The live app contents that reference an asset (what would block deleting it). Name the asset by id or by key. An empty list means nothing uses it.',
        inputSchema: assetRefSchema,
        outputSchema: usagesOutputSchema,
        annotations: READ,
        requires: 'read',
        handler: async (_ctx, input) => ({ usages: await read.usages(await resolveAssetId(deps, input)) }),
      }),
      defineTool({
        name: 'library_list_ui_text_to_translate',
        title: 'UI text to translate',
        description:
          'What a language still needs of the parent app\'s interface text: its counts, and each missing and out-of-date string (drafts too, with states) with its English, the translation as it is and the English it was written for, in the app\'s order. Also the rules for writing a translation. ' +
          'Write translations with library_upsert_assets (type "ui_text", items { uiKey, text }; a whole language fits in one call) or library_create_asset. Everything written is a draft until a person approves it in the CMS. English is refused: it is what the others are made from.',
        inputSchema: uiTextsToTranslateInputSchema,
        outputSchema: uiTextsToTranslateOutputSchema,
        annotations: READ,
        requires: 'read',
        handler: async (_ctx, input) => {
          await requireLanguage(deps, input.language);
          return { ...(await deps.library.uiTexts.toTranslate(input.language, input.states)), rules: UI_TEXT_RULES };
        },
      }),
      ...snapshotTools(deps),
      ...reviewTools(deps),
      ...soundTools(deps, resolver),
      ...writeTools(deps, adapters),
      ...mediaTools(deps, adapters),
      ...upsertTools(deps, adapters, resolver),
    ],
  };
}
