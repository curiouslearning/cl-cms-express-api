/** A content language. `code` is immutable and matches the lang ZIP filename suffix. */
export interface Language {
  code: string;
  /** Value devices see as the manifest `language` field. */
  tagId: string;
  displayName: string;
  displayNameNative: string;
  languageInEnglishName: string;
  description: string;
  createdAt: string;
  /** Distinct (engine, core, lang) tiles with at least one production lang pack. */
  gamesInProduction: number;
  /** Distinct tiles whose lang packs are all still in development. */
  gamesInDevelopment: number;
}

/** A lang-tier content item reference, used to count games and guard deletion. */
export interface LangContentRef {
  engineSlug: string;
  bookSlug: string;
  langCode: string;
  status: 'development' | 'production';
}
