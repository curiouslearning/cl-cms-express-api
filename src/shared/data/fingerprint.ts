import { createHash } from 'node:crypto';

/**
 * Pure fingerprint helpers for the language library (spec 019, data-model "Fingerprints"). A fingerprint is a
 * SHA-256 hex digest of canonical JSON (sorted keys) or of a string built from stored object metadata; nothing here
 * reads a file.
 */

export const sha256 = (text: string): string => createHash('sha256').update(text, 'utf8').digest('hex');

/** JSON with object keys sorted at every level, so equal data always serialises identically. */
export function canonicalJson(value: unknown): string {
  if (Array.isArray(value)) return `[${value.map((item) => canonicalJson(item)).join(',')}]`;
  if (value !== null && typeof value === 'object') {
    const entries = Object.entries(value as Record<string, unknown>)
      .filter(([, item]) => item !== undefined)
      .sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0))
      .map(([key, item]) => `${JSON.stringify(key)}:${canonicalJson(item)}`);
    return `{${entries.join(',')}}`;
  }
  return value === undefined ? 'null' : JSON.stringify(value);
}

const ofJson = (value: unknown): string => sha256(canonicalJson(value));

export const graphemeContentFingerprint = (grapheme: {
  text: string;
  notes: string | null;
  imageFingerprint: string | null;
  sounds: { id: string; phonemeId: string; sortOrder: number }[];
}): string =>
  ofJson({
    text: grapheme.text,
    notes: grapheme.notes,
    imageFingerprint: grapheme.imageFingerprint,
    sounds: grapheme.sounds.map(({ id, phonemeId, sortOrder }) => ({ id, phonemeId, sortOrder })),
  });

export const phonemeContentFingerprint = (phoneme: { label: string; ipa: string | null }): string =>
  ofJson({ label: phoneme.label, ipa: phoneme.ipa });

export const wordContentFingerprint = (word: {
  text: string;
  gloss: string | null;
  tags: string[] | null;
  segments: string[];
}): string => ofJson({ text: word.text, gloss: word.gloss, tags: word.tags ?? [], segments: word.segments });

export const syllableContentFingerprint = (syllable: { text: string }): string => ofJson({ text: syllable.text });

export const sentenceContentFingerprint = (sentence: { text: string; gloss: string | null }): string =>
  ofJson({ text: sentence.text, gloss: sentence.gloss });

/** A UI text (Git Issue #43): its app key and its text, spaces included. */
export const uiTextContentFingerprint = (uiText: { uiKey: string; text: string }): string => ofJson({ uiKey: uiText.uiKey, text: uiText.text });

export interface StoredFileMeta {
  key: string;
  contentType: string;
  size: number;
  /** The object store's checksum (`sha256:<hex>` or `md5:<hex>`). */
  checksum: string;
}

/** The fingerprint of one stored file, from the metadata the object store returned when it was written. */
export const fileFingerprint = (kind: 'audio' | 'image', file: StoredFileMeta): string =>
  sha256(`${kind}|${file.key}|${file.contentType}|${String(file.size)}|${file.checksum}`);

/** For a file stored before fingerprints existed (key set, fingerprint null): derived from what the row holds. */
export const legacyFileFingerprint = (key: string, contentType: string | null, updatedAt: Date): string =>
  sha256(`legacy|${key}|${contentType ?? ''}|${updatedAt.toISOString()}`);

/** A grapheme's audio fingerprint: its sounds' file fingerprints in sound order, null when no sound has audio. */
export function graphemeAudioFingerprint(soundFingerprints: (string | null)[]): string | null {
  if (soundFingerprints.every((fingerprint) => fingerprint === null)) return null;
  return sha256(soundFingerprints.map((fingerprint) => fingerprint ?? '').join('|'));
}

/** A snapshot digest over `(assetId, contentFingerprint, audioFingerprint)` sorted by asset id. */
export function snapshotDigest(items: { assetId: string; contentFingerprint: string; audioFingerprint: string | null }[]): string {
  const sorted = [...items].sort((a, b) => (a.assetId < b.assetId ? -1 : a.assetId > b.assetId ? 1 : 0));
  return ofJson(sorted.map((item) => [item.assetId, item.contentFingerprint, item.audioFingerprint]));
}
