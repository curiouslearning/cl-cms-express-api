import { defineTool, type ToolModule } from '@/features/mcp';
import type { LibraryAssetDetail, LibraryAssetSummary } from '../library.types';
import {
  assetDetailSchema,
  assetRefSchema,
  listAssetsInputSchema,
  listAssetsOutputSchema,
  summaryInputSchema,
  summaryOutputSchema,
  usagesOutputSchema,
} from './library.tool-schemas';
import { graphemeAdapter } from './asset-types/grapheme';
import { phonemeAdapter } from './asset-types/phoneme';
import { sentenceAdapter } from './asset-types/sentence';
import { syllableAdapter } from './asset-types/syllable';
import { wordAdapter } from './asset-types/word';
import { createLibraryReferenceResolver } from './library.references';
import { soundTools } from './library.sound-tools';
import { snapshotTools } from './library.snapshot-tools';
import { writeTools } from './library.write-tools';
import { absoluteUrl, requireLanguage, resolveAssetId, type LibraryToolDeps } from './library.tool-support';

const READ = { readOnlyHint: true, destructiveHint: false, idempotentHint: true } as const;

const withAbsoluteUrl = <T extends LibraryAssetSummary>(base: string, asset: T): T => ({ ...asset, audioUrl: absoluteUrl(base, asset.audioUrl) });

const detailWithAbsoluteUrls = (base: string, asset: LibraryAssetDetail): LibraryAssetDetail => {
  const withUrls = withAbsoluteUrl(base, asset);
  const { detail } = withUrls;
  if (detail.type === 'grapheme' || detail.type === 'phoneme') {
    return { ...withUrls, detail: { ...detail, sounds: detail.sounds.map((sound) => ({ ...sound, audioUrl: absoluteUrl(base, sound.audioUrl) })) } };
  }
  if (detail.type === 'word') {
    return {
      ...withUrls,
      detail: { ...detail, segments: detail.segments.map((s) => ({ ...s, sound: { ...s.sound, audioUrl: absoluteUrl(base, s.sound.audioUrl) } })) },
    };
  }
  return withUrls;
};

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
  for (const { slot, form } of deps.extraReferenceForms ?? []) resolver.register(slot, form);
  return {
    tools: [
      defineTool({
        name: 'library_get_summary',
        title: 'Library summary',
        description:
          'Counts of every asset type (grapheme, phoneme, syllable, word, sentence) in a language library, with how many lack audio, and the id of the latest snapshot. Start here to see what a language has.',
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
          'A filtered, sorted, paged list of one asset type in a language: filter by text (q), word tag, audio state (missing or linked) and whether an app uses it (any, none or an app id). Returns total, limit and offset for paging.',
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
      ...snapshotTools(deps),
      ...soundTools(deps, resolver),
      ...writeTools(deps, [phonemeAdapter(deps), graphemeAdapter(deps), wordAdapter(deps, resolver), syllableAdapter(deps), sentenceAdapter(deps), ...(deps.extraAdapters ?? [])]),
    ],
  };
}
