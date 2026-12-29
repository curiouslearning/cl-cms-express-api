import { z } from 'zod';
import { ASSET_TYPES } from '@/shared/data/asset-registry';
import { REVIEW_STATES } from '../library.schema';
import { listQuerySchema } from '../library.validation';

const language = z.string().trim().min(1, 'Language is required').max(64).describe('Language code, for example "sw". Case-sensitive: use the code exactly as languages_list gives it.');

/** `language` as every tool takes it (the REST layer's `languageCode`/`language`). */
export const languageField = { language };

/**
 * A key as stored: `<language>.<type>.<slug>`, the type and slug lower-case (slugs are lower-cased when the asset is
 * created) and NFC. The language code keeps its case: language codes are case-sensitive.
 */
export function normalizeKey(value: string): string {
  const key = value.normalize('NFC').trim();
  const [language, ...rest] = key.split('.');
  return rest.length === 0 ? key : [language, ...rest.map((part) => part.toLowerCase())].join('.');
}

/** The two ways to name an asset; exactly one must be given. */
export const refShape = {
  id: z.uuid().optional().describe('The asset id (a UUID). Give either id or key.'),
  key: z
    .string()
    .trim()
    .min(1)
    .max(200)
    .transform(normalizeKey)
    .optional()
    .describe('The stable key, for example "sw.word.kitabu" (language, type, slug; the language is case-sensitive, the rest is matched in lower case). Give either id or key.'),
};
export const exactlyOne = (value: { id?: string | undefined; key?: string | undefined }): boolean => (value.id === undefined) !== (value.key === undefined);
export const ONE_OF_MESSAGE = 'Give exactly one of "id" or "key"';

export type AssetRef = { id?: string | undefined; key?: string | undefined };

/** An object schema made of an asset reference plus `shape`; `id` xor `key`. */
export const withAssetRef = <S extends z.ZodRawShape>(shape: S) =>
  z.object({ ...refShape, ...shape }).strict().refine((value) => exactlyOne(value as AssetRef), { message: ONE_OF_MESSAGE });

export const assetRefSchema = withAssetRef({});

export const page = {
  limit: z.number().int().min(1).max(200).default(50).describe('Page size, 1 to 200 (default 50).'),
  offset: z.number().int().min(0).default(0).describe('Items to skip (default 0).'),
};

export const summaryInputSchema = z.object(languageField).strict();

/** The REST list query with real numbers for `limit` and `offset` (a client sends JSON numbers, not strings). */
export const listAssetsInputSchema = listQuerySchema.extend(page).extend({ language }).strict();

export const pageInputSchema = z.object({ ...languageField, ...page }).strict();

// ---- outputs: the shapes of library.types.ts, so a handler that returns anything else is an INTERNAL error ----

const phonemeRef = z.object({ id: z.string(), label: z.string(), ipa: z.string().nullable() });
const assetType = z.enum(ASSET_TYPES);

export const soundViewSchema = z.object({
  id: z.string(),
  graphemeId: z.string(),
  graphemeText: z.string(),
  phoneme: phonemeRef,
  hasAudio: z.boolean(),
  audioUrl: z.string().nullable(),
  sortOrder: z.number(),
});

const countsSchema = z.object({ total: z.number(), missingAudio: z.number() });

export const summaryOutputSchema = z.object({
  languageCode: z.string(),
  counts: z.object({ grapheme: countsSchema, phoneme: countsSchema, syllable: countsSchema, word: countsSchema, sentence: countsSchema, ui_text: countsSchema }),
  latestSnapshotId: z.string().nullable(),
});

/** A recording's review state (Git Issue #40; REST `CurrentReview`). */
export const currentReviewSchema = z.object({ state: z.enum(REVIEW_STATES), reviewedAt: z.string().nullable() });
/** An asset's own (REST `AssetReviewState`). */
export const assetReviewStateSchema = currentReviewSchema.extend({
  changedSince: z.boolean().describe("Whether the asset's text, gloss, picture, sounds, segments or pronunciation changed after the state was set (not its tags, notes or recordings)."),
});

export const assetSummarySchema = z.object({
  id: z.string(),
  key: z.string(),
  type: assetType,
  languageCode: z.string(),
  text: z.string(),
  gloss: z.string().nullable(),
  pronunciation: z.string().nullable(),
  tags: z.array(z.string()),
  audioState: z.enum(['linked', 'missing']),
  audioUrl: z.string().nullable(),
  soundsWithAudio: z.number().nullable(),
  soundsTotal: z.number().nullable(),
  usedByApps: z.array(z.object({ appId: z.string(), appName: z.string() })),
  pendingMediaDrafts: z.number().describe('How many pictures or recordings a token sent wait for a person to accept or discard them.'),
  review: assetReviewStateSchema.nullable().describe('The review state; null for a ui_text, which has its own approval.'),
  createdAt: z.string(),
  updatedAt: z.string(),
});

export const listAssetsOutputSchema = z.object({
  items: z.array(assetSummarySchema),
  total: z.number(),
  limit: z.number(),
  offset: z.number(),
});

const usedByAppSchema = z.object({
  appId: z.string(),
  appName: z.string(),
  contents: z.array(
    z.object({
      contentId: z.string(),
      contentName: z.string(),
      langCode: z.string(),
      active: z.boolean(),
      references: z.array(z.object({ path: z.string(), type: z.string(), id: z.string() })),
    }),
  ),
});

const detailPartSchema = z.discriminatedUnion('type', [
  z.object({ type: z.literal('grapheme'), notes: z.string(), hasImage: z.boolean(), sounds: z.array(soundViewSchema) }),
  z.object({ type: z.literal('phoneme'), ipa: z.string().nullable(), sounds: z.array(soundViewSchema) }),
  z.object({ type: z.literal('syllable') }),
  z.object({ type: z.literal('word'), segments: z.array(z.object({ position: z.number(), sound: soundViewSchema })) }),
  z.object({ type: z.literal('sentence') }),
  z.object({ type: z.literal('ui_text') }),
]);

/** A picture or recording a token wrote, waiting for a person signed in to the CMS (Git Issue #83; REST `MediaDraft`). */
export const mediaDraftSchema = z.object({
  id: z.string(),
  assetId: z.string(),
  assetType: z.enum(['grapheme', 'word', 'syllable', 'sentence']),
  field: z.enum(['image', 'audio']),
  soundId: z.string().nullable(),
  contentType: z.string(),
  bytes: z.number(),
  note: z.string().nullable().describe('What the sender wrote about a recording; null when none.'),
  status: z.enum(['pending', 'superseded', 'discarded', 'accepted']),
  createdAt: z.string(),
  createdBy: z.string(),
  reviewedBy: z.string().nullable(),
  reviewedAt: z.string().nullable(),
  fileUrl: z.string(),
});

export const assetDetailSchema = assetSummarySchema.extend({
  contentMarker: z.string().nullable().describe('Opaque: names the content as it is now. Send it with library_add_review; null for a ui_text.'),
  detail: detailPartSchema,
  usedBy: z.array(usedByAppSchema),
  mediaDrafts: z.array(mediaDraftSchema).describe('Pictures and recordings a token wrote, waiting for a person signed in to the CMS to accept or discard them (newest first). Apps are not served them.'),
});

/** One live content version that references the asset (the REST `/usages` item). */
const usageSchema = z.object({
  appId: z.string(),
  appName: z.string(),
  contentId: z.string(),
  contentName: z.string(),
  langCode: z.string(),
  contentVersionId: z.string().optional(),
  schemaRevision: z.number().optional(),
  schemaVersion: z.string().optional(),
  active: z.boolean(),
  references: z.array(z.object({ path: z.string(), type: z.string(), id: z.string() })),
});

export const usagesOutputSchema = z.object({ usages: z.array(usageSchema) });

// ---- snapshots ----

const typeCounts = z.object({ grapheme: z.number(), phoneme: z.number(), syllable: z.number(), word: z.number(), sentence: z.number(), ui_text: z.number() });

export const snapshotSchema = z.object({
  id: z.string(),
  languageCode: z.string(),
  day: z.string(),
  n: z.number(),
  digest: z.string(),
  assetCount: z.number(),
  counts: typeCounts,
  createdAt: z.string(),
  createdBy: z.string().nullable(),
});

export const snapshotDetailSchema = snapshotSchema.extend({
  items: z.array(
    z.object({
      assetId: z.string(),
      type: assetType,
      key: z.string(),
      text: z.string(),
      contentFingerprint: z.string(),
      audioFingerprint: z.string().nullable(),
    }),
  ),
});

export const snapshotPageSchema = z.object({ items: z.array(snapshotSchema), total: z.number(), limit: z.number(), offset: z.number() });

/** A snapshot is named by `id`, or as `latest` of a `language`. */
export const getSnapshotInputSchema = z
  .object({
    id: z.string().trim().min(1).max(100).optional().describe('The snapshot id, for example "sw-2026-11-09.1". Give this, or latest with language.'),
    latest: z.literal(true).optional().describe('Set to true, with language, to get the newest snapshot of a language.'),
    language: language.optional().describe('The language whose latest snapshot to get; only with latest: true.'),
  })
  .strict()
  .refine((value) => (value.id !== undefined) !== (value.latest === true && value.language !== undefined) && (value.id === undefined || (value.latest === undefined && value.language === undefined)), {
    message: 'Give either "id", or "latest": true together with "language"',
  });

export const createSnapshotInputSchema = z.object(languageField).strict();

export const createSnapshotOutputSchema = snapshotDetailSchema.extend({ unchanged: z.boolean() });

// ---- UI text to translate (Git Issue #43, piece 3) ----

const workState = z.enum(['missing', 'draft', 'outOfDate']);

export const uiTextsToTranslateInputSchema = z
  .object({
    ...languageField,
    states: z
      .array(workState)
      .min(1)
      .max(3)
      .default(['missing', 'outOfDate'])
      .describe('Which strings to list: missing, draft, outOfDate. Default: missing and outOfDate.'),
  })
  .strict();

export const uiTextsToTranslateOutputSchema = z.object({
  language: z.string(),
  sourceLanguage: z.string().describe('The language the translations are made from.'),
  total: z.number().describe('English strings.'),
  counts: z.object({ missing: z.number(), draft: z.number(), outOfDate: z.number(), approved: z.number() }),
  items: z.array(
    z.object({
      uiKey: z.string(),
      state: workState,
      english: z.string().describe('The English as it is now: translate this.'),
      text: z.string().nullable().describe('The translation as it is; null when missing.'),
      writtenFor: z.string().nullable().describe('The English the translation was written for; null when missing.'),
      note: z.string().optional().describe('How the app reads the string, when it splits it.'),
    }),
  ),
  rules: z.string().describe('How to write a translation.'),
});
