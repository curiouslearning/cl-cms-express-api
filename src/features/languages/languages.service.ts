import { ConflictError, NotFoundError } from '@/shared/http/errors';
import type { DeletedLanguage, LanguagePatch, LanguageRecord, LanguagesRepository } from './languages.repository';
import { languageStatus, type LanguageStatus } from './languages.status';
import type { LangContentRef, Language, LanguageCounts } from './languages.types';
import type { CreateLanguageInput, UpdateLanguageInput } from './languages.validation';

export interface LanguagesService {
  list: (statuses?: readonly LanguageStatus[]) => Promise<Language[]>;
  get: (code: string) => Promise<Language>;
  create: (input: CreateLanguageInput) => Promise<Language>;
  update: (code: string, input: UpdateLanguageInput) => Promise<Language>;
  /** Moves a language along the status machine; a move it does not allow is a 409 `INVALID_TRANSITION`. */
  changeStatus: (code: string, status: LanguageStatus) => Promise<Language>;
  /** Copies the template language's words and sentences into a language that is in setup; idempotent. */
  seedFromTemplate: (code: string) => Promise<SeedFromTemplateResult>;
  /** Whom the language was taken from: the ids of its reviewers and of the groups that listed a manifest of it. */
  remove: (code: string) => Promise<DeletedLanguage>;
}

/** What a seeding run created. */
export interface SeedFromTemplateResult {
  words: number;
  sentences: number;
}

export interface LanguagesServiceDeps {
  repository: LanguagesRepository;
  /** Every lang-tier content item; supplied by the content-items feature. */
  listLangContent: () => Promise<LangContentRef[]>;
  /** Graphemes + phonemes + words of a language; supplied by the phonics feature (default: none). */
  countPhonics?: (code: string) => Promise<number>;
  /** App contents in a language (spec 010; supplied by the apps feature, wired in app.ts). */
  countAppContents?: (code: string) => Promise<number>;
  /** The language library's own rows in a language (spec 019: syllables, sentences, UI text; wired in app.ts). */
  countLibrary?: (code: string) => Promise<number>;
  /** Recordings kept for a language, and what its letters' audio was made of (Git Issue #39; wired in app.ts). */
  countRecordings?: (code: string) => Promise<number>;
  /** Library snapshots of a language, by hand or by a Publish (Git Issue #58; wired in app.ts). */
  countSnapshots?: (code: string) => Promise<number>;
  /**
   * Live library registry rows per language (graphemes, phonemes, words, sentences), in one grouped query; a language
   * without rows is absent. `codes` limits it. Supplied by the library feature (wired in app.ts; default: none).
   */
  liveCounts?: (codes?: readonly string[]) => Promise<Map<string, LanguageCounts>>;
  /**
   * Seeds a language from the English template (spec 020): the `SeedLanguageFromTemplate` workflow, wired in app.ts. It
   * refuses a language that is not in setup (409). Default: copies nothing.
   */
  seedFromTemplate?: (code: string) => Promise<SeedFromTemplateResult>;
  /**
   * Called after a language is created, before `onChange`: makes its empty language manifest (#121; wired in app.ts).
   * A failure answers the create's error; the language then gets its manifest at the next start.
   */
  onCreated?: (code: string) => Promise<void>;
  /** Called after a successful editorial change, e.g. to schedule a rebuild. */
  onChange?: (reason: string) => Promise<void>;
  now?: () => Date;
}

/** Every refusal to delete a language in use ends with this: retiring is the way to take it out of use. */
const RETIRE_INSTEAD = '; retire it instead';

const ZERO_COUNTS: LanguageCounts = { graphemes: 0, phonemes: 0, words: 0, sentences: 0 };

type GameCounts = Map<string, { production: number; development: number }>;

/** A "game" is a distinct (engine, core, lang) tile; it counts as production if any of its lang packs is. */
export function countGames(items: LangContentRef[]): GameCounts {
  const tiles = new Map<string, { langCode: string; production: boolean }>();
  for (const item of items) {
    const key = `${item.engineSlug}|${item.bookSlug}|${item.langCode}`;
    const tile = tiles.get(key) ?? { langCode: item.langCode, production: false };
    if (item.status === 'production') tile.production = true;
    tiles.set(key, tile);
  }
  const counts: GameCounts = new Map();
  for (const tile of tiles.values()) {
    const count = counts.get(tile.langCode) ?? { production: 0, development: 0 };
    if (tile.production) count.production += 1;
    else count.development += 1;
    counts.set(tile.langCode, count);
  }
  return counts;
}

const toLanguage = (row: LanguageRecord, counts: GameCounts, library: ReadonlyMap<string, LanguageCounts>): Language => {
  const { production, development } = counts.get(row.code) ?? { production: 0, development: 0 };
  return {
    code: row.code,
    tagId: row.tagId,
    displayName: row.displayName,
    displayNameNative: row.displayNameNative,
    languageInEnglishName: row.languageInEnglishName,
    description: row.description,
    createdAt: row.createdAt.toISOString(),
    games: production + development,
    gamesInProduction: production,
    gamesInDevelopment: development,
    status: row.status,
    allowedTransitions: languageStatus.next(row.status),
    script: row.script,
    direction: row.direction,
    counts: library.get(row.code) ?? { ...ZERO_COUNTS },
  };
};

export function createLanguagesService({
  repository,
  listLangContent,
  countPhonics = () => Promise.resolve(0),
  countAppContents = () => Promise.resolve(0),
  countLibrary = () => Promise.resolve(0),
  countRecordings = () => Promise.resolve(0),
  countSnapshots = () => Promise.resolve(0),
  liveCounts = () => Promise.resolve(new Map()),
  seedFromTemplate = () => Promise.resolve({ words: 0, sentences: 0 }),
  onCreated = () => Promise.resolve(),
  onChange = () => Promise.resolve(),
  now = () => new Date(),
}: LanguagesServiceDeps): LanguagesService {
  const counts = async (): Promise<GameCounts> => countGames(await listLangContent());

  const get = async (code: string): Promise<Language> => {
    const row = await repository.findByCode(code);
    if (!row) throw new NotFoundError(`Language "${code}" not found`);
    const [games, library] = await Promise.all([counts(), liveCounts([code])]);
    return toLanguage(row, games, library);
  };

  return {
    list: async (statuses) => {
      const [rows, gameCounts, library] = await Promise.all([repository.findAll(), counts(), liveCounts()]);
      return rows
        .filter((row) => statuses === undefined || statuses.includes(row.status))
        .map((row) => toLanguage(row, gameCounts, library));
    },

    get,

    create: async (input) => {
      const row = await repository.insert({
        code: input.code,
        // Legacy manifest-facing fields default to the display name, matching existing rows.
        tagId: input.displayName,
        displayName: input.displayName,
        displayNameNative: input.displayNameNative || input.displayName,
        languageInEnglishName: input.displayName,
        description: input.description,
        createdAt: now(),
        status: languageStatus.initial,
        script: input.script,
        direction: input.direction,
      });
      if (!row) throw new ConflictError(`Language code "${input.code}" already exists`);
      await onCreated(row.code);
      await onChange('language created');
      return toLanguage(row, new Map(), new Map());
    },

    update: async (code, input) => {
      // Only user-editable fields change; tagId/languageInEnglishName stay as devices know them.
      const patch: LanguagePatch = {};
      if (input.displayName) patch.displayName = input.displayName;
      if (input.displayNameNative) patch.displayNameNative = input.displayNameNative;
      if (input.description !== undefined) patch.description = input.description;
      if (input.script) patch.script = input.script;
      if (input.direction) patch.direction = input.direction;
      // Nothing to change (an empty body, or only empty display names): no write and no rebuild (Git Issue #71).
      if (Object.keys(patch).length === 0) return get(code);
      const row = await repository.update(code, patch);
      if (!row) throw new NotFoundError(`Language "${code}" not found`);
      await onChange('language updated');
      return get(code);
    },

    changeStatus: async (code, to) => {
      // The write is a compare-and-set on the status read here. If someone else moved the language in between, read it
      // again and let the machine decide on the new status (a 409 if the move is no longer allowed).
      for (let attempt = 0; attempt < 3; attempt += 1) {
        const row = await repository.findByCode(code);
        if (!row) throw new NotFoundError(`Language "${code}" not found`);
        languageStatus.assertTransition(row.status, to, `language "${code}"`);
        const changed = await repository.setStatus(code, row.status, to);
        if (changed === undefined) throw new NotFoundError(`Language "${code}" not found`);
        if (changed === 'stale') continue;
        await onChange('language status changed');
        return get(code);
      }
      throw new ConflictError(`Language "${code}" is being changed by someone else; try again`);
    },

    seedFromTemplate: async (code) => {
      if (!(await repository.findByCode(code))) throw new NotFoundError(`Language "${code}" not found`);
      return seedFromTemplate(code);
    },

    remove: async (code) => {
      const items = (await listLangContent()).filter((item) => item.langCode === code);
      if (items.length > 0) {
        const production = items.filter((item) => item.status === 'production').length;
        const development = items.length - production;
        throw new ConflictError(
          `Language "${code}" has content (${String(production)} production, ${String(development)} development) and cannot be deleted${RETIRE_INSTEAD}`,
        );
      }
      if ((await countPhonics(code)) > 0) {
        throw new ConflictError(`Language "${code}" has graphemes, phonemes or words and cannot be deleted${RETIRE_INSTEAD}`);
      }
      if ((await countAppContents(code)) > 0) {
        throw new ConflictError(`Language "${code}" has app contents and cannot be deleted${RETIRE_INSTEAD}`);
      }
      if ((await countLibrary(code)) > 0) {
        throw new ConflictError(`Language "${code}" has library assets (syllables, sentences or UI text) and cannot be deleted${RETIRE_INSTEAD}`);
      }
      if ((await countRecordings(code)) > 0) throw new ConflictError(`This language has recordings that are kept; it cannot be deleted${RETIRE_INSTEAD}`);
      // Last, so that it is named only when nothing else is in the way.
      if ((await countSnapshots(code)) > 0) {
        throw new ConflictError(`Language "${code}" has library snapshots, which are never deleted (a Publish takes one), so it can only be retired, not deleted${RETIRE_INSTEAD}`);
      }
      // The repository checks again, atomically with the delete: a grapheme, phoneme, word, app content, recording
      // or snapshot created meanwhile wins.
      const deleted = await repository.deleteByCode(code);
      if (deleted === 'in-use') {
        throw new ConflictError(
          `Language "${code}" has graphemes, phonemes, words, library assets, library snapshots, recordings or app contents and cannot be deleted${RETIRE_INSTEAD}`,
        );
      }
      if (!deleted) throw new NotFoundError(`Language "${code}" not found`);
      await onChange('language deleted');
      return deleted;
    },
  };
}
