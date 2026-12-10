import { randomUUID } from 'node:crypto';
import type { AssetRegistryWriter } from '@/shared/data/asset-registry';
import { BatchError, type UnitHandle, type UnitOfWork } from '@/shared/data/unit-of-work';
import { ConflictError, DuplicateError, NotFoundError, ReferencedError, ValidationError } from '@/shared/http/errors';
import { uiTextFacts } from './library.facts';
import { byPositionThenKey, type LibraryRepository, type TextAssetPatch, type UiTextRecord } from './library.repository';
import type { TextAssetService } from './library.service';
import type {
  UiText,
  UiTextAudit,
  UiTextAuditLanguage,
  UiTextExport,
  UiTextImport,
  UiTextsToTranslate,
  UiTextState,
  UiTextToTranslate,
  UiTextWorkState,
} from './library.types';
import type { CreateUiTextInput, ImportUiTextsInput, UpdateUiTextInput } from './library.validation';

/** The source language of UI text: the app's strings are written in English first (PIN P1, the template language). */
export const UI_TEXT_SOURCE_LANGUAGE = 'en';

/** A language as the audit needs it. */
export interface UiTextLanguage {
  code: string;
  displayName: string;
  status: string;
}

export interface UiTextsServiceDeps {
  repository: LibraryRepository;
  /** Supplied by the languages feature (wired in app.ts); the repository re-checks atomically with the write. */
  languageExists: (code: string) => Promise<boolean>;
  /** Every language with its status (wired in app.ts): the audit leaves out English and retired ones (PIN P8). */
  listLanguages: () => Promise<readonly UiTextLanguage[]>;
  /** The import's all-or-nothing unit, and the registry writer it calls inside that unit. */
  unitOfWork: UnitOfWork;
  registry: AssetRegistryWriter<UnitHandle>;
  now?: () => Date;
  generateId?: () => string;
}

/** UI text (Git Issue #43): the text asset service, plus the import of the source language's file. */
export interface UiTextsService extends TextAssetService<UiText, CreateUiTextInput, UpdateUiTextInput, UiTextRecord> {
  /** What importing the file would add, change and leave; writes nothing. */
  previewImport: (input: ImportUiTextsInput) => Promise<UiTextImport>;
  /** Imports the file in one unit: adds new strings, updates changed ones, orders them as the file does (PIN P6). */
  importSource: (input: ImportUiTextsInput) => Promise<UiTextImport>;
  /**
   * Approves a translation as it is (piece 2): records who and when, and the English it now matches, so an out-of-date
   * one is up to date again. The route lets only an editor's signed-in session call it.
   */
  approve: (id: string, approver: string) => Promise<UiText>;
  /** Per language, what is missing, draft, out of date and approved. */
  audit: () => Promise<UiTextAudit>;
  /** A language's file for the app: every English key in English order, approved and up-to-date text, else English. */
  exportFile: (languageCode: string) => Promise<UiTextExport>;
  /**
   * What a language still needs, for Claude's drafts through MCP (piece 3): its counts, and each string in one of
   * `states` with its English, in English order. English itself is refused: the others are made from it.
   */
  toTranslate: (languageCode: string, states: readonly UiTextWorkState[]) => Promise<UiTextsToTranslate>;
}

/**
 * A translation's state against the English as it is now: out of date when the English is no longer the English it
 * was made from (that wins), otherwise approved or a draft.
 */
export function translationState(row: Pick<UiTextRecord, 'sourceText' | 'approvedAt'>, english: string | undefined): UiTextState {
  if (english === undefined || row.sourceText !== english) return 'outOfDate';
  return row.approvedAt === null ? 'draft' : 'approved';
}

/** The app replaces `{name}` (`\{(\w+)\}`) with a value. */
const PLACEHOLDER = /\{\w+\}/gu;
const placeholdersOf = (text: string): Set<string> => new Set(text.match(PLACEHOLDER) ?? []);

const invalid = (path: string, message: string): ValidationError => new ValidationError(message, [{ path: [path], message }]);

/**
 * What is wrong with a translation's placeholders, if anything: it keeps the English ones (PIN P4) and adds none
 * (PIN P15: a typo would show in the app). The MCP bulk write reports it as a conflict (piece 3).
 */
export function placeholderProblem(text: string, source: string): string | undefined {
  const own = placeholdersOf(text);
  const wanted = placeholdersOf(source);
  const lost = [...wanted].filter((name) => !own.has(name));
  const extra = [...own].filter((name) => !wanted.has(name));
  if (lost.length === 0 && extra.length === 0) return undefined;
  const problems = [
    ...(lost.length > 0 ? [`it must keep ${lost.join(', ')}`] : []),
    ...(extra.length > 0 ? [`${extra.join(', ')} ${extra.length === 1 ? "isn't" : "aren't"} in the English`] : []),
  ];
  return `The translation doesn't match the English placeholders: ${problems.join('; ')}`;
}

function checkPlaceholders(text: string, source: string): void {
  const problem = placeholderProblem(text, source);
  if (problem !== undefined) throw invalid('text', problem);
}

/** English made of parts joined by commas, without spaces (`M,T,W,T,F,S,S`): the app splits it at its commas. */
const COMMA_LIST = /^[^,\s]+(?:,[^,\s]+)+$/u;

/** What the drafting read tells Claude about such a string (PIN P25); saving doesn't check it. */
function listNote(english: string): string | undefined {
  if (!COMMA_LIST.test(english)) return undefined;
  const parts = String(english.split(',').length);
  return `The app splits this string at its commas into ${parts} parts: keep ${parts} parts, joined by commas without spaces.`;
}

/** What an import writes, worked out from the source rows as they are. */
interface ImportPlan {
  report: UiTextImport;
  creates: { uiKey: string; text: string; position: number }[];
  /** Changed texts, with their new position. */
  updates: { id: string; text: string; position: number }[];
  /** Rows whose text stays and whose position changes. */
  moves: { id: string; position: number }[];
}

/**
 * The file's strings take positions 0, 1, ... in its order; strings the file lacks are kept (PIN P3) and follow, in
 * their earlier order.
 */
function planImport(languageCode: string, current: readonly UiTextRecord[], strings: Readonly<Record<string, string>>): ImportPlan {
  const byKey = new Map(current.map((row) => [row.uiKey, row]));
  const entries = Object.entries(strings);
  const plan: ImportPlan = {
    report: { languageCode, total: entries.length, added: [], changed: [], unchanged: 0, notInFile: [], applied: false },
    creates: [],
    updates: [],
    moves: [],
  };
  entries.forEach(([uiKey, text], position) => {
    const row = byKey.get(uiKey);
    if (!row) {
      plan.report.added.push({ uiKey, text });
      plan.creates.push({ uiKey, text, position });
    } else if (row.text !== text) {
      plan.report.changed.push({ uiKey, from: row.text, to: text });
      plan.updates.push({ id: row.id, text, position });
    } else {
      plan.report.unchanged += 1;
      if (row.position !== position) plan.moves.push({ id: row.id, position });
    }
  });
  const inFile = new Set(entries.map(([uiKey]) => uiKey));
  const rest = current.filter((row) => !inFile.has(row.uiKey)).sort(byPositionThenKey);
  rest.forEach((row, n) => {
    plan.report.notInFile.push({ uiKey: row.uiKey, text: row.text });
    const position = entries.length + n;
    if (row.position !== position) plan.moves.push({ id: row.id, position });
  });
  return plan;
}

export function createUiTextsService({
  repository,
  languageExists,
  listLanguages,
  unitOfWork,
  registry,
  now = () => new Date(),
  generateId = randomUUID,
}: UiTextsServiceDeps): UiTextsService {
  const store = repository.uiTexts;
  const SOURCE = UI_TEXT_SOURCE_LANGUAGE;
  const notFound = (id: string): NotFoundError => new NotFoundError(`UI text "${id}" not found`);

  /** The source row of an app key, if there is one. */
  const sourceOf = async (uiKey: string): Promise<UiTextRecord | undefined> =>
    (await store.withKey(uiKey)).find((row) => row.languageCode === SOURCE);
  /** `english` is the current English of the row's key (a translation's state is read against it). */
  const view = (row: UiTextRecord, key: string, english: string | undefined): UiText => ({
    id: row.id,
    key,
    uiKey: row.uiKey,
    languageCode: row.languageCode,
    text: row.text,
    sourceText: row.sourceText,
    state: row.languageCode === SOURCE ? null : translationState(row, english),
    approvedAt: row.approvedAt?.toISOString() ?? null,
    approvedBy: row.approvedBy,
    hasAudio: row.audioKey !== null,
    createdAt: row.createdAt.toISOString(),
    updatedAt: row.updatedAt.toISOString(),
  });
  /** The library key lives on the registry row, written in the same transaction as the UI text. */
  const present = async (row: UiTextRecord): Promise<UiText> => {
    const asset = await repository.findAsset(row.id);
    if (!asset) throw new Error(`UI text ${row.id} has no registry row; reset and re-seed the database`);
    return view(row, asset.key, row.languageCode === SOURCE ? undefined : (await sourceOf(row.uiKey))?.text);
  };
  const requireRow = async (id: string): Promise<UiTextRecord> => {
    const row = await store.find(id);
    if (!row) throw notFound(id);
    return row;
  };
  const requireSourceLanguage = async (): Promise<void> => {
    if (!(await languageExists(SOURCE))) throw invalid('languageCode', `Add the language "${SOURCE}" before importing its UI text`);
  };

  return {
    list: async (languageCode) => {
      const rows = await store.list(languageCode);
      const keys = new Map((await repository.listAssets(languageCode)).map((asset) => [asset.id, asset.key]));
      // A translation has no position of its own: its list follows the English order (FR-014).
      const sources: UiTextRecord[] = languageCode === SOURCE ? [] : [...(await store.list(SOURCE))].sort(byPositionThenKey);
      const english = new Map(sources.map((row) => [row.uiKey, row.text]));
      const rank = new Map(sources.map((row, index) => [row.uiKey, index]));
      const rankOf = (row: UiTextRecord): number => rank.get(row.uiKey) ?? Number.MAX_SAFE_INTEGER;
      const ordered = languageCode === SOURCE ? rows : [...rows].sort((a, b) => rankOf(a) - rankOf(b));
      return ordered.map((row) => {
        const key = keys.get(row.id);
        if (key === undefined) throw new Error(`UI text ${row.id} has no registry row; reset and re-seed the database`);
        return view(row, key, english.get(row.uiKey));
      });
    },

    get: async (id) => present(await requireRow(id)),

    create: async (input) => {
      if (!(await languageExists(input.languageCode))) throw invalid('languageCode', `Unknown language "${input.languageCode}"`);
      let position: number | null = null;
      let sourceText: string | null = null;
      if (input.languageCode === SOURCE) {
        // A string added by hand goes after the others.
        position = (await store.list(SOURCE)).reduce((last, row) => Math.max(last, row.position ?? -1), -1) + 1;
      } else {
        const source = await sourceOf(input.uiKey);
        if (!source) throw invalid('uiKey', `"${input.uiKey}" isn't an English string; add or import it in English first`);
        checkPlaceholders(input.text, source.text);
        sourceText = source.text;
      }
      const at = now();
      const row = await store.insert({
        id: generateId(),
        languageCode: input.languageCode,
        uiKey: input.uiKey,
        text: input.text,
        position,
        sourceText,
        approvedAt: null,
        approvedBy: null,
        audioKey: null,
        audioType: null,
        audioFingerprint: null,
        audioBytes: null,
        createdAt: at,
        updatedAt: at,
      });
      if (row === 'taken') throw new DuplicateError(`"${input.uiKey}" already has a UI text in "${input.languageCode}"`);
      if (row === 'no-language') throw invalid('languageCode', `Unknown language "${input.languageCode}"`);
      return present(row);
    },

    update: async (id, input) => {
      const row = await requireRow(id);
      if (input.text === undefined || input.text === row.text) return present(row);
      const patch: TextAssetPatch<UiTextRecord> = { text: input.text, updatedAt: now() };
      if (row.languageCode !== SOURCE) {
        // A rewritten translation is a draft again (piece 2), made from the English as it is now.
        patch.approvedAt = null;
        patch.approvedBy = null;
        const source = await sourceOf(row.uiKey);
        if (source) {
          checkPlaceholders(input.text, source.text);
          patch.sourceText = source.text;
        }
      }
      const updated = await store.update(id, patch);
      if (updated === 'not-found') throw notFound(id);
      if (updated === 'taken') throw new ConflictError(`"${row.uiKey}" already has a UI text in this language`);
      return present(updated);
    },

    delete: async (id) => {
      const row = await requireRow(id);
      if (row.languageCode === SOURCE) {
        // PIN P14: the English goes last, so no translation is left without the string it translates.
        const translations = (await store.withKey(row.uiKey)).filter((other) => other.languageCode !== SOURCE).length;
        if (translations > 0) {
          const one = translations === 1;
          throw new ConflictError(`"${row.uiKey}" has ${String(translations)} translation${one ? '' : 's'}; delete ${one ? 'it' : 'them'} first`);
        }
      }
      const outcome = await store.delete(id);
      if (outcome === 'not-found') throw notFound(id);
      if ('referenced' in outcome) throw new ReferencedError('This UI text', outcome.referenced);
      return outcome;
    },

    approve: async (id, approver) => {
      const row = await requireRow(id);
      if (row.languageCode === SOURCE) throw invalid('id', 'English needs no approval: the translations are made from it');
      const source = await sourceOf(row.uiKey);
      if (!source) throw new ConflictError(`"${row.uiKey}" has no English string to approve it against`);
      // PIN P18: approved as is, it must still keep the placeholders of the English it now matches.
      checkPlaceholders(row.text, source.text);
      // PIN P21: approving isn't a change of the text, so the update time stays (and the registry is touched at it).
      const updated = await store.update(id, { approvedAt: now(), approvedBy: approver, sourceText: source.text, updatedAt: row.updatedAt });
      if (updated === 'not-found') throw notFound(id);
      if (updated === 'taken') throw new ConflictError(`"${row.uiKey}" already has a UI text in this language`);
      return present(updated);
    },

    audit: async () => {
      const english = [...(await store.list(SOURCE))].sort(byPositionThenKey);
      const languages = (await listLanguages()).filter((language) => language.code !== SOURCE && language.status !== 'retired');
      const audited: UiTextAuditLanguage[] = [];
      for (const language of languages) {
        const own = new Map((await store.list(language.code)).map((row) => [row.uiKey, row]));
        const entry: UiTextAuditLanguage = {
          languageCode: language.code,
          displayName: language.displayName,
          counts: { missing: 0, draft: 0, outOfDate: 0, approved: 0 },
          keys: { missing: [], draft: [], outOfDate: [] },
        };
        for (const source of english) {
          const translation = own.get(source.uiKey);
          const state = translation ? translationState(translation, source.text) : 'missing';
          entry.counts[state] += 1;
          if (state !== 'approved') entry.keys[state].push(source.uiKey);
        }
        audited.push(entry);
      }
      return { sourceLanguage: SOURCE, total: english.length, languages: audited };
    },

    exportFile: async (languageCode) => {
      if (!(await languageExists(languageCode))) throw invalid('language', `Unknown language "${languageCode}"`);
      const english = [...(await store.list(SOURCE))].sort(byPositionThenKey);
      // PIN P20: an empty file must never replace the app's own.
      if (english.length === 0) throw new ConflictError("There's no English UI text yet; import the app's English file first");
      const own = languageCode === SOURCE ? new Map<string, UiTextRecord>() : new Map((await store.list(languageCode)).map((row) => [row.uiKey, row]));
      const lines = english.map((source) => {
        const translation = own.get(source.uiKey);
        const text = translation && translationState(translation, source.text) === 'approved' ? translation.text : source.text;
        return `  ${JSON.stringify(source.uiKey)}: ${JSON.stringify(text)}`;
      });
      // Written line by line like the app's files (two-space indent, final newline): JSON.stringify of an object would
      // move keys that look like numbers to the front, and the order is the English file's (PIN P6).
      return { fileName: `${languageCode}.json`, text: `{\n${lines.join(',\n')}\n}\n` };
    },

    toTranslate: async (languageCode, states) => {
      if (languageCode === SOURCE) throw invalid('language', `"${SOURCE}" is the English the translations are made from; name another language`);
      if (!(await languageExists(languageCode))) throw invalid('language', `Unknown language "${languageCode}"`);
      const english = [...(await store.list(SOURCE))].sort(byPositionThenKey);
      const own = new Map((await store.list(languageCode)).map((row) => [row.uiKey, row]));
      const wanted = new Set(states);
      const counts = { missing: 0, draft: 0, outOfDate: 0, approved: 0 };
      const items: UiTextToTranslate[] = [];
      for (const source of english) {
        const translation = own.get(source.uiKey);
        const state = translation ? translationState(translation, source.text) : 'missing';
        counts[state] += 1;
        if (state === 'approved' || !wanted.has(state)) continue;
        const note = listNote(source.text);
        items.push({
          uiKey: source.uiKey,
          state,
          english: source.text,
          text: translation?.text ?? null,
          writtenFor: translation?.sourceText ?? null,
          ...(note === undefined ? {} : { note }),
        });
      }
      return { language: languageCode, sourceLanguage: SOURCE, total: english.length, counts, items };
    },

    previewImport: async (input) => {
      await requireSourceLanguage();
      return planImport(SOURCE, await store.list(SOURCE), input.strings).report;
    },

    importSource: async (input) => {
      await requireSourceLanguage();
      try {
        // The unit holds the source language's import lock: two imports (or an MCP import of English) never interleave.
        return await unitOfWork.run(
          async (unit) => {
            const plan = planImport(SOURCE, await store.list(SOURCE), input.strings);
            const at = now();
            const created = await store.insertMany(
              plan.creates.map(({ uiKey, text, position }) => ({
                id: generateId(),
                languageCode: SOURCE,
                uiKey,
                text,
                position,
                sourceText: null,
                approvedAt: null,
                approvedBy: null,
                audioKey: null,
                audioType: null,
                audioFingerprint: null,
                audioBytes: null,
                createdAt: at,
                updatedAt: at,
              })),
              unit,
            );
            const changed = await store.updateMany(plan.updates.map(({ id, text, position }) => ({ id, patch: { text, position, updatedAt: at } })), unit);
            // A new position alone is not a change of the string: no new update time, no registry write.
            await store.updateMany(plan.moves.map(({ id, position }) => ({ id, patch: { position } })), unit);
            for (const row of created) await registry.register(unit, { id: row.id, languageCode: row.languageCode, type: 'ui_text', ...uiTextFacts(row), at });
            for (const row of changed) await registry.touch(unit, row.id, { ...uiTextFacts(row), at });
            return { ...plan.report, applied: true };
          },
          { language: SOURCE },
        );
      } catch (error: unknown) {
        if (error instanceof BatchError) throw new ConflictError('The English UI text changed during the import; preview the file again');
        throw error;
      }
    },
  };
}
