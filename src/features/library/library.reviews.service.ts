import { randomUUID } from 'node:crypto';
import type { UnitHandle } from '@/shared/data/unit-of-work';
import { CodedConflictError, ForbiddenError, NotFoundError, ValidationError } from '@/shared/http/errors';
import type { AudioVersionRecord } from './library.audio-versions.repository';
import { isDraftWriter, type MediaWriter } from './library.media-drafts.service';
import type { LibraryAssetRecord } from './library.repository';
import type { NewReview, ReviewCredential, ReviewPage, ReviewRecord, ReviewsRepository, ReviewState, StateReview } from './library.reviews.repository';

/** The state an asset or a recording is in. */
export interface CurrentReview {
  state: ReviewState;
  /** When it was set; null: never. */
  reviewedAt: string | null;
  /**
   * Whether what a learner sees or hears described in the asset changed after a review found something (`contentMarkerOf`:
   * not tags, notes or recordings); the state stays until someone sets another.
   */
  changedSince: boolean;
}

/** One entry in an asset's review history, as the API and the tools show it. */
export interface AssetReview {
  id: string;
  assetId: string;
  /** The recording the entry is about; null for the asset itself. */
  audioVersionId: string | null;
  /** Null for a comment that changed no state. */
  state: ReviewState | null;
  comment: string | null;
  /** session: a signed-in person. bearer: a token, in its owner's name. */
  via: ReviewCredential;
  createdAt: string;
  /** Email, for editors only, as a recording's uploader. */
  createdBy: string | null;
}

export interface AssetReviewPage extends ReviewPage {
  items: AssetReview[];
  /** All entries of the asset and its recordings. */
  total: number;
}

export interface ReviewInput {
  state?: ReviewState | undefined;
  /** Trimmed by the input schema; null when blank. */
  comment?: string | null | undefined;
  /** The marker of the content the writer read (`contentMarkerOf`); not checked when absent. */
  contentMarker?: string | undefined;
}

/** An entry that passed every check and is not stored yet (`prepare`). */
export interface PreparedReview {
  review: NewReview;
  /** The states it may not replace. */
  unlessState: readonly ReviewState[];
}

export type ReviewTarget = { assetId: string } | { audioVersionId: string };

export interface ReviewsServiceDeps {
  repository: ReviewsRepository;
  /** The registry's row of an asset, a deleted one's too. */
  findAsset: (id: string) => Promise<LibraryAssetRecord | undefined>;
  /** The marker of an asset's content now (`contentMarkerOf`); null for one that is gone. */
  contentMarker: (assetId: string) => Promise<string | null>;
  findAudioVersion: (id: string) => Promise<Pick<AudioVersionRecord, 'id' | 'assetId'> | undefined>;
  now?: () => Date;
  generateId?: () => string;
}

/**
 * Review states and comments of assets and recordings (Git Issue #40, R-61): information for people, read by nothing that
 * is served or published. The caller's role is the route's business, so another entry point can use these rules.
 */
export interface ReviewsService {
  /** `prepare`, then `store` in a transaction of its own. */
  add: (target: ReviewTarget, input: ReviewInput, by: MediaWriter) => Promise<AssetReview>;
  /**
   * Reads and checks everything an entry needs, and stores nothing, so it runs before a unit of work opens; 409 when the
   * writer names a content that is not the asset's any more (for a recording too: it is judged against its asset's text).
   * A token may set `aiChecked` only, and not over what a person found; it may always comment.
   */
  prepare: (target: ReviewTarget, input: ReviewInput, by: MediaWriter) => Promise<PreparedReview>;
  /** Adds a prepared entry, in the caller's unit when there is one: only the insert, on the unit's own connection (Git Issue #62). */
  store: (prepared: PreparedReview, unit?: UnitHandle) => Promise<AssetReview>;
  /** A page of the entries of an asset and its recordings, newest first; a deleted asset's too. 404 for an id the library never had. */
  list: (assetId: string, page: ReviewPage, showAuthor: boolean) => Promise<AssetReviewPage>;
  /** The state of each of an asset's recordings that has one, by version id, against the marker of the asset's content now. */
  ofRecordings: (assetId: string, contentMarker: string | null) => Promise<Map<string, CurrentReview>>;
}

export const NOT_REVIEWED: CurrentReview = { state: 'notReviewed', reviewedAt: null, changedSince: false };

/** What only a person sets, so a token neither sets nor replaces it. */
const FOUND_BY_A_PERSON: readonly ReviewState[] = ['nativeReviewed', 'problemFound'];

const view = (row: ReviewRecord, showAuthor: boolean): AssetReview => ({
  id: row.id,
  assetId: row.assetId,
  audioVersionId: row.audioVersionId,
  state: row.state,
  comment: row.comment,
  via: row.via,
  createdAt: row.createdAt.toISOString(),
  createdBy: showAuthor ? row.createdBy : null,
});

/** A state from the entry that set it, against the asset's content now (asked for only when the entry can be outdated; null: the asset is gone). */
export const currentReview = (review: StateReview | undefined, contentMarker: () => string | null): CurrentReview => {
  if (!review) return NOT_REVIEWED;
  const now = review.state === 'notReviewed' ? null : contentMarker();
  return { state: review.state, reviewedAt: review.createdAt.toISOString(), changedSince: now !== null && review.contentFingerprint !== now };
};

export function createReviewsService({ repository, findAsset, contentMarker, findAudioVersion, now = () => new Date(), generateId = randomUUID }: ReviewsServiceDeps): ReviewsService {
  const prepare: ReviewsService['prepare'] = async (target, { state, comment = null, contentMarker: read }, by) => {
    if (state === undefined && comment === null) throw new ValidationError('Set a state, write a comment, or both', [{ path: ['state'], message: 'A state or a comment is required' }]);
    if (state === 'problemFound' && comment === null) throw new ValidationError('Say what the problem is', [{ path: ['comment'], message: 'A comment is required for problemFound' }]);

    const version = 'audioVersionId' in target ? await findAudioVersion(target.audioVersionId) : undefined;
    if ('audioVersionId' in target && !version) throw new NotFoundError(`Recording "${target.audioVersionId}" not found`);
    const assetId = 'assetId' in target ? target.assetId : (version?.assetId ?? '');
    const asset = await findAsset(assetId);
    if (!asset || asset.retiredAt !== null) throw new NotFoundError(`Library asset "${assetId}" not found`);
    if (asset.assetType === 'ui_text') throw new ValidationError('A UI text has its own approval, not a review state', [{ path: ['id'], message: 'The asset is a UI text' }]);

    const byToken = isDraftWriter(by);
    if (byToken && state !== undefined && state !== 'aiChecked') {
      throw new ForbiddenError(`A token cannot set "${state}": a person signed in to the CMS sets it. A token may set "aiChecked" and comment`);
    }
    // Read before the write: an edit that lands in between leaves this marker on the entry, so the state shows as outdated.
    const marker = await contentMarker(assetId);
    if (marker === null) throw new NotFoundError(`Library asset "${assetId}" not found`);
    if (read !== undefined && read !== marker) {
      throw new CodedConflictError('REVIEW_CONTENT_CHANGED', 'The content of this asset changed since it was read. Read it again before reviewing it');
    }
    return {
      review: {
        id: generateId(),
        assetId,
        languageCode: asset.languageCode,
        audioVersionId: version?.id ?? null,
        state: state ?? null,
        comment,
        contentFingerprint: marker,
        via: byToken ? 'bearer' : 'session',
        createdAt: now,
        createdBy: by.email,
      },
      unlessState: byToken && state !== undefined ? FOUND_BY_A_PERSON : [],
    };
  };

  const store: ReviewsService['store'] = async ({ review, unlessState }, unit) => {
    const result = await repository.add(review, unlessState, unit);
    if (result.outcome === 'no-language' || result.outcome === 'no-asset') throw new NotFoundError(`Library asset "${review.assetId}" not found`);
    if (result.outcome === 'refused') throw new ForbiddenError(`A person set "${result.state}", and a token cannot replace it. A token may still comment`);
    return view(result.review, true);
  };

  return {
    add: async (target, input, by) => store(await prepare(target, input, by)),
    prepare,
    store,

    list: async (assetId, { limit, offset }, showAuthor) => {
      if (!(await findAsset(assetId))) throw new NotFoundError(`Library asset "${assetId}" not found`);
      const { items, total } = await repository.listFor(assetId, { limit, offset });
      return { items: items.map((row) => view(row, showAuthor)), total, limit, offset };
    },

    ofRecordings: async (assetId, marker) =>
      new Map(
        (await repository.currentOf(assetId)).flatMap((review) => (review.audioVersionId === null ? [] : [[review.audioVersionId, currentReview(review, () => marker)] as const])),
      ),
  };
}
