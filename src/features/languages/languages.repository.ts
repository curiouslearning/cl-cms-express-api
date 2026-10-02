export interface LanguageRecord {
  code: string;
  tagId: string;
  displayName: string;
  displayNameNative: string;
  languageInEnglishName: string;
  description: string;
  createdAt: Date;
}

export type LanguagePatch = Partial<Pick<LanguageRecord, 'displayName' | 'displayNameNative' | 'description'>>;

/** Data-access port for languages. */
export interface LanguagesRepository {
  findAll: () => Promise<LanguageRecord[]>;
  findByCode: (code: string) => Promise<LanguageRecord | undefined>;
  /** Returns undefined when the code is already taken. */
  insert: (row: LanguageRecord) => Promise<LanguageRecord | undefined>;
  update: (code: string, patch: LanguagePatch) => Promise<LanguageRecord | undefined>;
  deleteByCode: (code: string) => Promise<boolean>;
}
