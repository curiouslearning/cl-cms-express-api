import type { LanguageApp, LanguageAppsBuilder } from '@/features/language-apps';
import type { DetailedAppCheck } from '@/features/language-assets';
import { RECORDED_TYPES, type AssetToRecord, type OpenedLibrary, type RecordedType } from '@/features/library';
import { compareText } from '@/shared/data/collation';
import { NotFoundError, ValidationError } from '@/shared/http/errors';
import type { RecordingWorklist, WorklistItem, WorklistToCreate } from './recording-worklist.types';
import type { WorklistQuery } from './recording-worklist.validation';

/** Read-only ports of other features (wired in src/app.ts). */
export interface RecordingWorklistDeps<L extends Pick<OpenedLibrary, 'toRecord'> = OpenedLibrary> {
  languageExists: (code: string) => Promise<boolean>;
  /** The spec 029 builder: the language's app list, from its manifest. */
  apps: Pick<LanguageAppsBuilder, 'build'>;
  /** Opens one language's library: read once, then the items and every check come from memory. */
  library: { open: (languageCode: string) => Promise<L> };
  /** The checks of several apps in one language, read from the opened library (language assets' `checkMany`). */
  checkMany: (apps: readonly LanguageApp[], languageCode: string, library: L) => Promise<DetailedAppCheck[]>;
}

export interface RecordingWorklistService {
  /** What still needs a recording in a language (404 for an unknown one). Stores nothing. */
  get: (languageCode: string, query: WorklistQuery) => Promise<RecordingWorklist>;
}

type FailingItem = DetailedAppCheck['rules'][number]['failing'][number];

/** Its text is too long for the rule, which takes another text. */
const isTooLong = ({ failed }: FailingItem): boolean => failed.some(({ type, severity }) => type === 'maxTextLength' && severity === 'blocking');

/**
 * A recording can make the item pass: the missing one blocks it (a rule that only warns passes the item without), and its
 * text is not too long too, which takes another text.
 */
const recordingHelps = (item: FailingItem): boolean =>
  item.failed.some(({ type, severity }) => type === 'audioRequired' && severity === 'blocking') && !isTooLong(item);

/**
 * The keys of the items a game needs recorded: those that fail a rule it is short of for their recording. A rule already
 * met needs none. A word with no or too many stones still counts, as splitting it (again) can fix that.
 */
const unrecordedKeys = (check: DetailedAppCheck): Set<string> =>
  new Set(check.rules.filter((rule) => rule.short > 0).flatMap((rule) => rule.failing.filter(recordingHelps).map((item) => item.key)));

/** A phoneme has no recording of its own: a game that needs one needs the letters' unrecorded sounds that use it. */
const isNamedBy = (item: AssetToRecord, keys: ReadonlySet<string>): boolean =>
  keys.has(item.key) || (item.sounds ?? []).some(({ phonemeKey }) => phonemeKey !== null && keys.has(phonemeKey));

/** What a game needs first; then by type, text (the shared collation) and id. */
const byNeed = (a: WorklistItem, b: WorklistItem): number =>
  Number(b.neededBy.length > 0) - Number(a.neededBy.length > 0) ||
  RECORDED_TYPES.indexOf(a.type) - RECORDED_TYPES.indexOf(b.type) ||
  compareText(a.text, b.text) ||
  compareText(a.id, b.id);

const isRecorded = (type: string): type is RecordedType => (RECORDED_TYPES as readonly string[]).includes(type);

/**
 * What the games' rules ask for beyond the library items that match them, where a new item can help: not a rule that counts
 * what an app uses, as nothing uses a new item yet, nor one about phonemes, which this list never has. The same need (type,
 * tag and longest text) is one line with the largest number, as one new item serves every rule that has it. An item whose
 * text is too long for the rule does not count, as a new one can stand in for it; where every matching item must pass it
 * cannot, so there the item counts and has to be shortened.
 */
function toCreateFor(checks: readonly DetailedAppCheck[]): WorklistToCreate[] {
  const lines = new Map<string, WorklistToCreate>();
  for (const { appId, title, rules } of checks) {
    for (const { assetType: type, filter, validations, needed, matching, allMustPass, failing } of rules) {
      const missing = needed - matching + (allMustPass ? 0 : failing.filter(isTooLong).length);
      if (missing <= 0 || !isRecorded(type) || (filter.usedBy ?? 'none') !== 'none') continue;
      const tag = filter.tag ?? null;
      const maxTextLength = validations.find((validation) => validation.type === 'maxTextLength')?.max ?? null;
      const key = JSON.stringify([type, tag, maxTextLength]);
      const line = lines.get(key) ?? { type, upTo: 0, tag, maxTextLength, neededBy: [] };
      line.upTo = Math.max(line.upTo, missing);
      if (!line.neededBy.some((game) => game.appId === appId)) line.neededBy.push({ appId, title });
      lines.set(key, line);
    }
  }
  return [...lines.values()].sort(
    (a, b) =>
      RECORDED_TYPES.indexOf(a.type) - RECORDED_TYPES.indexOf(b.type) ||
      compareText(a.tag ?? '', b.tag ?? '') ||
      (a.maxTextLength ?? Number.MAX_SAFE_INTEGER) - (b.maxTextLength ?? Number.MAX_SAFE_INTEGER),
  );
}

export function createRecordingWorklistService<L extends Pick<OpenedLibrary, 'toRecord'>>({
  languageExists,
  apps,
  library,
  checkMany,
}: RecordingWorklistDeps<L>): RecordingWorklistService {
  return {
    get: async (languageCode, { type, neededBy, limit, offset }) => {
      if (!(await languageExists(languageCode))) throw new NotFoundError(`Unknown language "${languageCode}"`);
      // Switched on, publishable or not: a game that cannot be published yet is the one still waiting for recordings.
      const games = (await apps.build(languageCode)).apps.filter((app) => app.state === 'on');
      if (neededBy !== undefined && neededBy !== 'any' && !games.some((game) => game.appId === neededBy)) {
        const message = `"${neededBy}" is not a game switched on in "${languageCode}"`;
        throw new ValidationError(message, [{ path: ['neededBy'], message }]);
      }
      const opened = await library.open(languageCode);
      const checks = (await checkMany(games, languageCode, opened)).map((check) => ({ check, keys: unrecordedKeys(check) }));

      const all = (await opened.toRecord())
        .map((item): WorklistItem => ({
          ...item,
          neededBy: checks.filter(({ keys }) => isNamedBy(item, keys)).map(({ check: { appId, title } }) => ({ appId, title })),
          sounds: item.sounds?.map(({ id, phoneme, pendingDraft }) => ({ id, phoneme, pendingDraft })) ?? null,
        }))
        .sort(byNeed);
      const isNeededBy = (item: Pick<WorklistItem, 'neededBy'>, appId: string): boolean => item.neededBy.some((game) => game.appId === appId);
      const countOf = (wanted: RecordedType): number => all.filter((item) => item.type === wanted).length;
      const isWanted = (item: Pick<WorklistItem, 'type' | 'neededBy'>): boolean =>
        (type === undefined || item.type === type) &&
        (neededBy === undefined || (neededBy === 'any' ? item.neededBy.length > 0 : isNeededBy(item, neededBy)));
      const matches = all.filter(isWanted);

      return {
        languageCode,
        counts: { grapheme: countOf('grapheme'), syllable: countOf('syllable'), word: countOf('word'), sentence: countOf('sentence') },
        games: checks.map(({ check: { appId, title, status, message, rules } }) => ({
          appId,
          title,
          status,
          message,
          short: rules.reduce((sum, rule) => sum + rule.short, 0),
          toRecord: all.filter((item) => isNeededBy(item, appId)).length,
          notInLibrary: rules.reduce((sum, rule) => sum + Math.max(0, rule.needed - rule.matching), 0),
        })),
        toCreate: toCreateFor(checks.map(({ check }) => check)).filter(isWanted),
        items: matches.slice(offset, offset + limit),
        total: matches.length,
        limit,
        offset,
      };
    },
  };
}
