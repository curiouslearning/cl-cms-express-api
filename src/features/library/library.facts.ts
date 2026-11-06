import { legacyFileFingerprint, sentenceContentFingerprint, syllableContentFingerprint } from '@/shared/data/fingerprint';
import type { SentenceRecord, SyllableRecord } from './library.repository';

/** What the registry stores for an asset, derived from its own row (spec 019 data-model "Fingerprints"). */
export interface RegistryFacts {
  text: string;
  contentFingerprint: string;
  audioFingerprint: string | null;
}

/** A stored file's fingerprint, or the legacy form for a file stored before fingerprints existed. */
const fileFingerprintOf = (row: { audioKey: string | null; audioType: string | null; audioFingerprint: string | null; updatedAt: Date }): string | null =>
  row.audioKey === null ? null : (row.audioFingerprint ?? legacyFileFingerprint(row.audioKey, row.audioType, row.updatedAt));

export const syllableFacts = (row: SyllableRecord): RegistryFacts => ({
  text: row.text,
  contentFingerprint: syllableContentFingerprint({ text: row.text }),
  audioFingerprint: fileFingerprintOf(row),
});

export const sentenceFacts = (row: SentenceRecord): RegistryFacts => ({
  text: row.text,
  contentFingerprint: sentenceContentFingerprint({ text: row.text, gloss: row.gloss }),
  audioFingerprint: fileFingerprintOf(row),
});
