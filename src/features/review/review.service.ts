import { z } from 'zod';
import { appKey, PACK_KINDS } from '@/features/v2-format';
import type { CurrentUser } from '@/shared/auth/auth';
import { ForbiddenError } from '@/shared/http/errors';
import type { ReviewAsset, ReviewAssetPage, ReviewAssetType, ReviewGame, ReviewLanguage } from './review.types';
import type { AssetsQuery } from './review.validation';

/** The public projection of an asset, as games get it: the parts a reviewer needs (wired in src/app.ts). */
export interface ReviewProjection {
  type: string;
  id: string;
  text?: string;
  imageUrl?: string | null;
  audioUrl?: string | null;
  sounds?: readonly { phoneme: { label: string }; audioUrl: string | null }[];
}

/** Read-only ports of other features (wired in src/app.ts). */
export interface ReviewDeps {
  /** The codes of the languages the reviewer covers; read at every request, so a change counts at once. */
  languagesOf: (email: string) => Promise<readonly string[]>;
  /** The CMS's languages, in list order. */
  languages: () => Promise<readonly ReviewLanguage[]>;
  /** One page of a language's assets of one type, ordered by text. */
  assetPage: (query: AssetsQuery) => Promise<{ items: readonly { id: string }[]; total: number }>;
  /** The public projections of assets, by `type:id`; one that is gone has none. */
  project: (language: string, refs: readonly { type: ReviewAssetType; id: string }[], base: string) => Promise<ReadonlyMap<string, { projection: ReviewProjection } | { problem: string }>>;
  /** Whether the language is active in the CMS now. */
  isActive: (language: string) => Promise<boolean>;
  /** The JSON of the language's file in the live revision, as it was written; undefined when it has none. */
  liveLanguageFile: (language: string) => Promise<unknown>;
  /** A pack's version; null when the CMS no longer has it. */
  packVersion: (id: string) => Promise<number | null>;
}

/** What a reviewer is shown of a published language file (`V2LanguageFile`). */
const liveFileSchema = z.object({
  apps: z.array(
    z.object({
      engine: z.string(),
      book: z.string().nullable(),
      title: z.string(),
      packs: z.array(z.object({ kind: z.enum(PACK_KINDS), id: z.string() })),
    }),
  ),
});

export interface ReviewService {
  languages: (user: CurrentUser) => Promise<ReviewLanguage[]>;
  assets: (user: CurrentUser, query: AssetsQuery, base: string) => Promise<ReviewAssetPage>;
  games: (user: CurrentUser, language: string) => Promise<ReviewGame[]>;
}

const toAsset = (type: ReviewAssetType, { id, text = '', imageUrl = null, audioUrl = null, sounds }: ReviewProjection): ReviewAsset => ({
  type,
  id,
  text,
  imageUrl,
  recordings: sounds ? sounds.map((sound) => ({ label: sound.phoneme.label, audioUrl: sound.audioUrl })) : [{ label: null, audioUrl }],
});

export function createReviewService(deps: ReviewDeps): ReviewService {
  /** The same refusal whether or not the CMS has the language, so a reviewer cannot probe for others. */
  const requireLanguage = async (user: CurrentUser, language: string): Promise<void> => {
    if (!(await deps.languagesOf(user.email)).includes(language)) throw new ForbiddenError('You do not review this language');
  };

  return {
    languages: async (user) => {
      const mine = new Set(await deps.languagesOf(user.email));
      return (await deps.languages()).filter(({ code }) => mine.has(code)).map(({ code, displayName }) => ({ code, displayName }));
    },

    assets: async (user, query, base) => {
      const { language, type, limit, offset } = query;
      await requireLanguage(user, language);
      const { items, total } = await deps.assetPage(query);
      const projected = await deps.project(language, items.map(({ id }) => ({ type, id })), base);
      const assets = items.flatMap(({ id }) => {
        const found = projected.get(`${type}:${id}`);
        return found && 'projection' in found ? [toAsset(type, found.projection)] : [];
      });
      return { items: assets, total, limit, offset };
    },

    games: async (user, language) => {
      await requireLanguage(user, language);
      // Published games only (product owner, 28 Dec 2026): what the last Publish or rollback made live, never the
      // manifest, which staff may have changed since. A language retired after that Publish shows nothing.
      if (!(await deps.isActive(language))) return [];
      const file = await deps.liveLanguageFile(language);
      if (file === undefined) return [];
      const parsed = liveFileSchema.safeParse(file);
      // Not a ZodError, which would answer 400: the reviewer's request is fine, the stored file is not.
      if (!parsed.success) throw new Error(`The live file of the language "${language}" cannot be read: ${parsed.error.message}`);
      const games = await Promise.all(
        parsed.data.apps.map(async ({ engine, book, title, packs }): Promise<ReviewGame[]> => {
          const versions = await Promise.all(packs.map(async ({ kind, id }) => ({ kind, version: await deps.packVersion(id) })));
          const known = versions.flatMap(({ kind, version }) => (version === null ? [] : [{ kind, version }]));
          // A part the CMS no longer has must not go unsaid, so the whole game is left out.
          return known.length === versions.length ? [{ appKey: appKey(engine, book), title, packs: known }] : [];
        }),
      );
      return games.flat();
    },
  };
}
