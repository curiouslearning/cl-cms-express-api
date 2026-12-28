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
  /**
   * The language's app list, in its order, with the state of the manifest it is built from (null without one) and
   * whether the language itself is active. `visible`: switched on, and nothing stops it from being published (a pinned
   * part that no longer exists does).
   */
  games: (language: string) => Promise<{
    active: boolean;
    manifestState: 'development' | 'qa' | 'production' | null;
    apps: readonly { appKey: string; title: string; visible: boolean; packs: readonly { kind: string; version: number }[] }[];
  }>;
}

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
      const { active, manifestState, apps } = await deps.games(language);
      // Published games only (product owner, 28 Dec 2026), by the publish rule: what the public address serves.
      if (!active || manifestState === null || manifestState === 'development') return [];
      return apps
        .filter(({ visible }) => visible)
        .map(({ appKey, title, packs }) => ({ appKey, title, packs: packs.map(({ kind, version }) => ({ kind, version })) }));
    },
  };
}
