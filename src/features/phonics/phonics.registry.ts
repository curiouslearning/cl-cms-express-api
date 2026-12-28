import {
  graphemeAudioFingerprint,
  graphemeContentFingerprint,
  legacyFileFingerprint,
  phonemeContentFingerprint,
  wordContentFingerprint,
} from '@/shared/data/fingerprint';
import type { GraphemeRecord, PhonemeRecord, SoundRecord, WordRecord } from './phonics.repository';

/** What the registry stores for an asset (spec 019 data-model "Fingerprints"), derived from its rows. */
export interface RegistryFacts {
  text: string;
  contentFingerprint: string;
  audioFingerprint: string | null;
}

/** A stored file's fingerprint, or the legacy form for a file stored before fingerprints existed. */
export const fileFingerprintOf = (
  key: string | null,
  type: string | null,
  fingerprint: string | null,
  updatedAt: Date,
): string | null => (key === null ? null : (fingerprint ?? legacyFileFingerprint(key, type, updatedAt)));

export const graphemeFacts = (grapheme: GraphemeRecord, sounds: readonly SoundRecord[]): RegistryFacts => {
  const ordered = [...sounds].sort(
    (a, b) => a.sortOrder - b.sortOrder || a.createdAt.getTime() - b.createdAt.getTime() || a.id.localeCompare(b.id),
  );
  return {
    text: grapheme.text,
    contentFingerprint: graphemeContentFingerprint({
      text: grapheme.text,
      notes: grapheme.notes,
      imageFingerprint: fileFingerprintOf(grapheme.imageKey, grapheme.imageType, grapheme.imageFingerprint, grapheme.updatedAt),
      sounds: ordered.map(({ id, phonemeId, sortOrder }) => ({ id, phonemeId, sortOrder })),
    }),
    audioFingerprint: graphemeAudioFingerprint(
      ordered.map((sound) => fileFingerprintOf(sound.audioKey, sound.audioType, sound.audioFingerprint, sound.updatedAt)),
    ),
  };
};

export const phonemeFacts = (phoneme: PhonemeRecord): RegistryFacts => ({
  text: phoneme.label,
  contentFingerprint: phonemeContentFingerprint({ label: phoneme.label, ipa: phoneme.ipa }),
  audioFingerprint: null,
});

export const wordFacts = (word: WordRecord, segmentSoundIds: readonly string[]): RegistryFacts => ({
  text: word.text,
  contentFingerprint: wordContentFingerprint({ text: word.text, gloss: word.gloss, tags: word.tags, segments: [...segmentSoundIds] }),
  audioFingerprint: fileFingerprintOf(word.audioKey, word.audioType, word.audioFingerprint, word.updatedAt),
});
