// Public types of the activity library (CLT-132, F6): what `/api/activity-library` answers. A read model: nothing here
// is stored.
import type { Orientation } from '@/features/engines';
import type { LanguageApp } from '@/features/language-apps';
import type { AppAssetCheck } from '@/features/language-assets';
import type { RequirementList } from '@/features/requirements';

/** `game` for an engine without a core level; `book-player` for one with it (its cores are books). */
export type ActivityKind = 'game' | 'book-player';

/** One uploaded version of a tier (one content item). */
export interface TierVersion {
  id: string;
  version: number;
  versionNotes: string;
  /** The ZIP's size, in bytes. */
  size: number;
  /** The extracted pack's size and file count (spec 028); null while not known. */
  packBytes: number | null;
  fileCount: number | null;
  hasIcon: boolean;
  uploadedBy: string | null;
  createdAt: string;
}

/**
 * A tier's version count and its newest version (the highest, whatever its status), or null when it has none. Not what
 * a Publish ships: that is the version each language manifest pins (#121).
 */
export interface TierSummary {
  count: number;
  newest: TierVersion | null;
}

/** One language tier: the lang packs of one engine (a game) or of one book, in one language. */
export interface ActivityLanguage {
  langCode: string;
  /** Null when the language is not in the languages list. */
  languageDisplayName: string | null;
  lang: TierSummary;
}

/** A book of the book player: a core record, a reserved core slug or core/lang uploads under its slug. */
export interface ActivityBook {
  slug: string;
  /** The core record's title, else the slug. */
  title: string;
  /** True when it has a core record. */
  initialized: boolean;
  core: TierSummary;
  languages: ActivityLanguage[];
}

/** An engine: a record, a reserved slug, or uploads under its slug. */
export interface ActivityEngine {
  slug: string;
  /** The record's title, else the slug. */
  title: string;
  kind: ActivityKind;
  /** True when it has an engine record. */
  initialized: boolean;
  engine: TierSummary;
  /** Its books, by title: a book player's; a game has none unless uploaded before its core level changed. */
  books: ActivityBook[];
  /** Its engine-level languages, by name: a game's; a book player has none unless uploaded before its core level changed. */
  languages: ActivityLanguage[];
}

/** `GET /api/activity-library`: every engine, by title. */
export interface ActivityLibrary {
  engines: ActivityEngine[];
}

/** CLT-129's requirements list in force for an engine or a book: where it comes from, its revision, its rule count. */
export interface RequirementsSummary {
  source: RequirementList['source'];
  /** Null for the built-in draft. */
  revision: number | null;
  ruleCount: number;
}

/** The engine settings an editor sees (and changes through `PATCH /api/engines/{slug}`). */
export interface EngineSettings {
  orientation: Orientation;
  userType: string;
  cacheable: boolean;
  urlTemplate: string;
}

/** A book with every core version and its own requirements list. */
export interface ActivityBookDetail extends ActivityBook {
  versions: TierVersion[];
  /**
   * The book's own active list: additions and replacements CLT-129 applies on top of the engine's list (both together
   * are what the book is checked against); null when the book has none.
   */
  requirements: RequirementsSummary | null;
}

/** `GET /api/activity-library/{engine}`. */
export interface ActivityEngineDetail extends Omit<ActivityEngine, 'books'> {
  /** Null while the engine is not initialized. */
  settings: EngineSettings | null;
  /** Every engine version, newest first. */
  versions: TierVersion[];
  /** The engine's list in force (its active version or built-in draft), for a game and a book player; null when none. */
  requirements: RequirementsSummary | null;
  books: ActivityBookDetail[];
}

/** The language app (spec 029/035) of a lang tier: whether and how the language publishes the activity. */
export type ActivityLangApp = Pick<LanguageApp, 'appKey' | 'state' | 'title' | 'visible' | 'problems' | 'packs'>;

/** `GET /api/activity-library/{engine}/languages/{code}`: one lang tier, the header card of the page. */
export interface ActivityLangDetail {
  engine: Pick<ActivityEngine, 'slug' | 'title' | 'kind'>;
  /** The book of a book player's lang tier; null for a game. */
  book: Pick<ActivityBook, 'slug' | 'title'> | null;
  language: { code: string; displayName: string | null };
  /** Every lang version, newest first. */
  versions: TierVersion[];
  /** The language's app-list entry for the app key; null when it has none. */
  app: ActivityLangApp | null;
  /**
   * What the activity needs from the language's library against what it has (CLT-130's per-app check), run whatever
   * the app's state; null when the language is not in the languages list or has no app entry.
   */
  library: AppAssetCheck | null;
}
