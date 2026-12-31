// The public projections of the syllables and sentences that resolved gameplay documents carry (Git Issue #114,
// `specs/114-reference-kinds/contracts/reference-kinds.md` §3), for the apps feature's reference port (wired in
// src/app.ts next to phonics' projector), and the mock counterpart of the write's FOR SHARE lock.
import type { LibraryRepository, SentenceRecord, SyllableRecord, TextAssetRepository } from './library.repository';

/** Where games fetch syllable and sentence recordings: public, any origin (mounted by src/app.ts). */
export const PUBLIC_SYLLABLE_AUDIO_PATH = '/api/public/syllables';
export const PUBLIC_SENTENCE_AUDIO_PATH = '/api/public/sentences';

/** The reference kinds the library owns. */
export type LibraryReferenceType = 'syllable' | 'sentence';

/** A syllable or sentence in a resolved document (schemas `cms-syllable`, `cms-sentence`). */
export interface PublicTextAsset {
  type: LibraryReferenceType;
  id: string;
  text: string;
  audioUrl: string | null;
}

/** What a reference resolves to: its projection, or why it cannot be used in the language. */
export type LibraryProjected = { projection: PublicTextAsset } | { problem: 'not-found' | 'wrong-language' };

const PATHS: Readonly<Record<LibraryReferenceType, string>> = {
  syllable: PUBLIC_SYLLABLE_AUDIO_PATH,
  sentence: PUBLIC_SENTENCE_AUDIO_PATH,
};

type TextRow = SyllableRecord | SentenceRecord;

const storeOf = (repository: LibraryRepository, type: LibraryReferenceType): TextAssetRepository<TextRow> =>
  (type === 'syllable' ? repository.syllables : repository.sentences) as TextAssetRepository<TextRow>;

const isLibraryType = (type: string): type is LibraryReferenceType => type === 'syllable' || type === 'sentence';

/**
 * Projects syllable and sentence references in one language: reads each kind's rows of the language once (only the
 * kinds the references use), and looks up only the ids it does not find, together, to tell a missing row from one of another
 * language. URLs are absolute with `base` (an empty base gives origin-relative URLs, the fingerprint form).
 */
export async function projectLibraryReferences(
  repository: LibraryRepository,
  languageCode: string,
  refs: readonly { type: LibraryReferenceType; id: string }[],
  base: string,
): Promise<Map<string, LibraryProjected>> {
  const out = new Map<string, LibraryProjected>();
  const rowsOf = new Map<LibraryReferenceType, Map<string, TextRow>>();
  for (const type of new Set(refs.map((ref) => ref.type))) {
    rowsOf.set(type, new Map((await storeOf(repository, type).list(languageCode)).map((row) => [row.id, row])));
  }
  const missing: Record<LibraryReferenceType, string[]> = { syllable: [], sentence: [] };
  for (const { type, id } of refs) {
    const key = `${type}:${id}`;
    if (out.has(key)) continue;
    const row = rowsOf.get(type)?.get(id);
    if (row) {
      out.set(key, { projection: { type, id, text: row.text, audioUrl: row.audioKey === null ? null : `${base}${PATHS[type]}/${id}/audio` } });
    } else {
      missing[type].push(id);
      out.set(key, { problem: 'not-found' });
    }
  }
  for (const type of ['syllable', 'sentence'] as const) {
    if (missing[type].length === 0) continue;
    for (const id of await storeOf(repository, type).findExisting(missing[type])) out.set(`${type}:${id}`, { problem: 'wrong-language' });
  }
  return out;
}

/**
 * The mock counterpart of `lockLibraryReferenceTargets`: the keys (`type:id`) of the referenced syllables and
 * sentences that still exist; other kinds are not the library's and are ignored (the in-memory repositories serialise
 * through the shared language lock instead of row locks).
 */
export const mockLibraryReferenceLocker =
  (repository: LibraryRepository) =>
  async (targets: readonly { type: string; id: string }[]): Promise<Set<string>> => {
    const found = new Set<string>();
    for (const { type, id } of targets) {
      if (isLibraryType(type) && (await storeOf(repository, type).find(id))) found.add(`${type}:${id}`);
    }
    return found;
  };
