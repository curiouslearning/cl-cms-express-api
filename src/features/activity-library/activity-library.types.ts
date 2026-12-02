// Public types of the activity library (CLT-132, F6): what `/api/activity-library` answers. A read model: nothing here
// is stored.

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

/** A tier's version count and its newest version (the one the next Publish uses), or null when it has none. */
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
  /** A book player's books, by title; empty for a game. */
  books: ActivityBook[];
  /** A game's languages, by name; empty for a book player (its languages are under its books). */
  languages: ActivityLanguage[];
}

/** `GET /api/activity-library`: every engine, by title. */
export interface ActivityLibrary {
  engines: ActivityEngine[];
}
