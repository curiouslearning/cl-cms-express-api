import { legacyFileFingerprint, sentenceContentFingerprint, syllableContentFingerprint, uiTextContentFingerprint } from '@/shared/data/fingerprint';
import type { SentenceRecord, SyllableRecord, UiTextRecord } from './library.repository';

/** What the registry stores for an asset, derived from its own row (spec 019 data-model "Fingerprints"). */
export interface RegistryFacts {
  text: string;
  /** What the key's slug is made from when it isn't the text (UI text). */
  keyText?: string;
  contentFingerprint: string;
  audioFingerprint: string | null;
}

/** A stored file's fingerprint, or the legacy form for a file stored before fingerprints existed. */
export const fileFingerprintOf = (row: { audioKey: string | null; audioType: string | null; audioFingerprint: string | null; updatedAt: Date }): string | null =>
  row.audioKey === null ? null : (row.audioFingerprint ?? legacyFileFingerprint(row.audioKey, row.audioType, row.updatedAt));

export const syllableFacts = (row: SyllableRecord): RegistryFacts => ({
  text: row.text,
  contentFingerprint: syllableContentFingerprint({ text: row.text }),
  audioFingerprint: fileFingerprintOf(row),
});

/** A UI text's library key comes from its app key, dots as dashes: `fr.ui_text.common-tryagain` (Git Issue #43). */
export const uiTextFacts = (row: UiTextRecord): RegistryFacts => ({
  text: row.text,
  keyText: row.uiKey.replace(/\./gu, '-'),
  contentFingerprint: uiTextContentFingerprint({ uiKey: row.uiKey, text: row.text }),
  audioFingerprint: fileFingerprintOf(row),
});

export const sentenceFacts = (row: SentenceRecord): RegistryFacts => ({
  text: row.text,
  contentFingerprint: sentenceContentFingerprint({ text: row.text, gloss: row.gloss }),
  audioFingerprint: fileFingerprintOf(row),
});
