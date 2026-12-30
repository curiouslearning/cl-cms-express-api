import { canonicalJson, sha256 } from '@/shared/data/fingerprint';
import type { SourceItem, SourceSound } from './library.source';

/** How a phoneme is read: its IPA, or its label when it has none (as a word's derived pronunciation). */
const spoken = ({ phoneme }: SourceSound): string => phoneme.ipa ?? phoneme.label;

const contentOf = ({ asset, detail }: SourceItem): unknown => {
  switch (detail.type) {
    case 'grapheme':
      return { text: asset.text, picture: asset.picture ?? null, sounds: detail.sounds.map((sound) => ({ phonemeId: sound.phoneme.id, spoken: spoken(sound) })) };
    case 'phoneme':
      return { text: asset.text, ipa: detail.ipa };
    case 'word':
      return {
        text: asset.text,
        gloss: asset.gloss,
        segments: detail.segments.map(({ sound }) => ({ soundId: sound.id, letter: sound.graphemeText })),
        pronunciation: asset.pronunciation,
      };
    default:
      return { text: asset.text, gloss: asset.gloss };
  }
};

/**
 * An opaque marker of what a learner sees or hears described in an asset, for its reviews (Git Issue #40, R-61): its text,
 * gloss and picture, a letter's sounds, a word's segments, and the pronunciation derived from the phonemes. Tags, notes and
 * recordings are not in it. The registry's content fingerprint is another thing: snapshots and the content copy use it,
 * and it has the tags and notes but not the pronunciation.
 */
export const contentMarkerOf = (item: SourceItem): string => sha256(canonicalJson({ type: item.asset.type, ...(contentOf(item) as object) }));
