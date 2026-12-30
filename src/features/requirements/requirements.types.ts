import type { GameAssetType } from '@/shared/data/asset-registry';

/**
 * POC for CLT-129 (F26): what a game needs from a language library, and what checking one language reports.
 * Everything here is a draft to find out what the spec should say; open points are marked PIN.
 */

export type Severity = 'blocking' | 'warning';

/**
 * The validation catalogue (D5), defined in code. PIN A5: `imageRequired` is left out (only letters have an image
 * flag in the library); `minReviewState` waits for review state (CLT-126). `maxStones` is the POC's addition to D5:
 * the most segments (FTM's stones) a word may have, for word rules only.
 */
export type Validation =
  | { type: 'audioRequired'; severity: Severity }
  | { type: 'maxTextLength'; severity: Severity; max: number }
  | { type: 'maxStones'; severity: Severity; max: number };

export type ValidationType = Validation['type'];

/**
 * Which library items a rule counts (D5). PIN: the library applies `tag` to words only, and `usedBy` takes an app id,
 * while requirements belong to the engine.
 */
export interface RuleFilter {
  tag?: string;
  usedBy?: string;
}

/** One line of a requirements list. PIN A1: `minCount` is a field here, and a shortfall is always blocking. */
export interface Rule {
  key: string;
  label: string;
  assetType: GameAssetType;
  filter: RuleFilter;
  minCount: number;
  /**
   * Every matching item must pass the blocking checks, and `minCount` is a floor (PIN A2). Left out when false, so
   * lists saved before it existed read the same.
   */
  allMustPass?: boolean;
  validations: Validation[];
}

/** A built-in draft list, written in code. */
export interface RequirementSet {
  engineSlug: string;
  /** Where the set came from, shown with it. */
  note: string;
  rules: Rule[];
}

/**
 * How a saved version was made: saved by an admin, imported by hand from a requirements file, or read from an
 * uploaded engine or book ZIP (D4).
 */
export type SavedSource = 'admin' | 'import' | 'package';

/** Where a list in use came from. */
export type ListSource = SavedSource | 'built-in' | 'dry-run';

/** Whose list: an engine's own (`coreSlug` null), or one book's additions and replacements (D2). */
export interface Scope {
  engineSlug: string;
  coreSlug: string | null;
}

/** One saved version. */
export interface VersionView extends Scope {
  /** 1, 2, … per engine, and per book. */
  revision: number;
  note: string;
  rules: Rule[];
  source: SavedSource;
  /** The one version in use (D3). */
  active: boolean;
  savedAt: Date;
  savedBy: string;
}

export type VersionSummary = Omit<VersionView, 'rules'> & { ruleCount: number };

/**
 * The list in use for an engine or a book: its active version, or (an engine only) its built-in draft while it has no
 * active version. PIN: the built-in draft goes once lists are stored.
 */
export interface RequirementList extends Scope {
  /** Null for the built-in draft. */
  revision: number | null;
  source: ListSource;
  note: string;
  rules: Rule[];
  savedAt: Date | null;
  savedBy: string | null;
}

/** One line of a list's change log (D3): a version saved, or a version made active. */
export type LogEntry =
  | { action: 'saved'; at: Date; by: string; revision: number; source: SavedSource; note: string }
  | { action: 'activated'; at: Date; by: string; revision: number; previousRevision: number | null };

/** The library facts the check needs about one item. */
export interface CheckItem {
  id: string;
  key: string;
  text: string;
  /** The library's audio state: for a letter, every one of its sounds is recorded. */
  audioState: 'linked' | 'missing';
  /** Words: how many segments (FTM's stones) the word is split into, 0 when not split yet. Null for other items. */
  segments: number | null;
}

/** An item as the library lists it. */
export type LibraryItem = Omit<CheckItem, 'segments'>;

export type Status = 'complete' | 'warnings' | 'blocking';

export interface ItemFailure {
  id: string;
  key: string;
  text: string;
  /**
   * Each check the item fails, with what it measured: characters as a reader sees them for `maxTextLength`, stones for
   * `maxStones` (0: not split yet), null for `audioRequired`.
   */
  failed: { type: ValidationType; severity: Severity; measured: number | null }[];
}

export interface RuleResult {
  key: string;
  label: string;
  assetType: GameAssetType;
  /** The rule's minimum count; with `allMustPass`, the larger of it and `matching`. */
  needed: number;
  /** The rule requires every matching item to pass. */
  allMustPass: boolean;
  /** Library items of the rule's type that match its filter. */
  matching: number;
  /** Matching items that pass every blocking validation. */
  passing: number;
  /** How many more passing items are needed: needed minus passing, never below 0. */
  short: number;
  status: Status;
  /** Matching items that fail at least one validation. PIN A3: a shortfall has no items to name, only `short`. */
  failures: ItemFailure[];
}

/** Where a checked rule came from: the engine's list, or the book's (an added or replacing rule, D2). */
export type Origin = 'engine' | 'core';

export type CheckedRule = RuleResult & {
  origin: Origin;
  /** A book's rule that takes the place of the engine's rule with the same key (#15). False for every other rule. */
  replaces: boolean;
  /** Why the rule matched nothing although items may exist: its "used by" app no longer exists (finding 2). */
  note: string | null;
};

/** Which list was checked: its version (null for the built-in draft or a dry run) and where it came from. */
export interface ListRef {
  revision: number | null;
  source: ListSource;
}

/**
 * The overall answer: the worst rule's status, or `no-requirements` when neither the engine nor the book has a list in
 * use (finding 15). No list is the normal state for most games, so it is an answer, not an error, and a consumer
 * (CLT-130) can't mistake it for complete. PIN: D6 names only the other three.
 */
export type CheckStatus = Status | 'no-requirements';

export interface CheckResult extends Scope {
  languageCode: string;
  /** The engine's list. Null when the engine has none: a book's list is then checked on its own (PIN A7). */
  engineList: ListRef | null;
  /** When checking a book: its list, or null when the book has none. Always null when checking an engine. */
  coreList: ListRef | null;
  status: CheckStatus;
  rules: CheckedRule[];
}

/** One library item a rule matched: its id, and its stable key (what other features publish, D16). */
export interface MatchedItem {
  id: string;
  key: string;
}

/**
 * The check with every rule's matched items: the internal port other features use (CLT-130, Miguel's review point 9).
 * Each rule comes with itself as the list has it (Git Issue #41: what it counts and checks). The HTTP check answers
 * without both, as the CLT-129 contract says.
 */
export interface AssetCheck extends Omit<CheckResult, 'rules'> {
  rules: (CheckedRule & { matched: MatchedItem[]; rule: Rule })[];
}

/**
 * A language's library already read once (CLT-130 review #3): the asset check lists from it and counts stones from
 * it, so checking several apps of one language reads the library once.
 */
export interface CheckReader {
  list: (query: LibraryItemsQuery) => Promise<{ items: LibraryItem[]; total: number }>;
  /** Words: how many segments each word has, by word id. */
  wordSegments: () => ReadonlyMap<string, number>;
}

/** One page of the library list, as the check reads it (the library port, D6). */
export interface LibraryItemsQuery {
  language: string;
  type: GameAssetType;
  tag?: string;
  usedBy?: string;
  sort: 'text';
  limit: number;
  offset: number;
}
