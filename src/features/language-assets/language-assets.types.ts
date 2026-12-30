import type { AssetCheck } from '@/features/requirements';
import type { GameAssetType } from '@/shared/data/asset-registry';

// Public types of the language asset set (CLT-130, F25): what `GET /api/languages/{code}/assets` answers.

/** One library asset a language's apps use: its stable key and its type (keys, never ids: CLT-129 D16). */
export interface LanguageAsset {
  key: string;
  type: GameAssetType;
  /**
   * Bytes of its stored files: a letter's picture and all its sounds, a word's, syllable's or sentence's recording
   * (PIN P9). 0 when it has no file yet; null when a file's size is not known (stored before sizes were kept, PIN P3).
   */
  size: number | null;
}

/** The download-size estimate of a language's asset set (CLT-130 AC5). */
export interface SizeEstimate {
  /** The sum of the known sizes, in bytes. Assets only: the packs list their own sizes (PIN P4). */
  bytes: number;
  /** Assets whose size is not known: counted, never guessed (PIN P3). */
  unknownSizes: number;
  /** What the estimate leaves out (PIN P7). */
  note: string;
}

type CheckedRule = AssetCheck['rules'][number];

/** One rule of an app's check: CLT-129's counts and status, with the failing items by key. */
export interface RuleAssetCheck
  extends Pick<CheckedRule, 'key' | 'label' | 'assetType' | 'needed' | 'matching' | 'passing' | 'short' | 'status' | 'note'> {
  /** Matching items that fail at least one check (no recording, too long, too many stones), by key. */
  failing: Omit<CheckedRule['failures'][number], 'id'>[];
}

/** CLT-129's overall status, or `check-failed` when the check could not run (it informs only, CLT-129 D18). */
export type AppCheckStatus = AssetCheck['status'] | 'check-failed';

/** Required versus available for one visible app of the language (the spec 029 app list, CLT-129 D17). */
export interface AppAssetCheck {
  appId: string;
  engine: string;
  book: string | null;
  title: string;
  status: AppCheckStatus;
  /** Why the check could not run; null otherwise. */
  message: string | null;
  rules: RuleAssetCheck[];
}

/** An app's check for other features, never a route's answer: each rule also says what it counts, checks and whether every item must pass (Git Issue #41). */
export interface DetailedAppCheck extends Omit<AppAssetCheck, 'rules'> {
  rules: (RuleAssetCheck & Pick<CheckedRule, 'allMustPass'> & Pick<CheckedRule['rule'], 'filter' | 'validations'>)[];
}

/** The assets one visible app uses: what its rules matched, and what its engine's live gameplay documents point at (Git Issue #58). */
export interface AppAssetUse {
  appId: string;
  /** Keys of the set, sorted (plain code-unit order), each once. */
  keys: string[];
}

/** One language's asset set and the check of each of its visible apps (what Publish works out). */
export interface LanguageAssetSet {
  langCode: string;
  /** Sorted by key (plain code-unit order), each key once. */
  assets: LanguageAsset[];
  estimate: SizeEstimate;
  /** The visible apps, in the app list's display order. */
  apps: AppAssetCheck[];
  /**
   * The assets each visible app uses, in the same order, without the apps whose check could not run; for the
   * provenance of a Publish, never a route's answer.
   */
  uses: AppAssetUse[];
}

/** What `GET /api/languages/{code}/assets` answers: the set, and whether Publish ships the language (review #8). */
export interface LanguageAssets extends Omit<LanguageAssetSet, 'uses'> {
  /** True when Publish writes this language's file: the language is Active with at least one published app. */
  published: boolean;
}
