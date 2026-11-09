import { z } from 'zod';
import type { GraphemeView, SoundView, WordView } from '../library.tool-support';

/**
 * A sound as every tool shows it, the read tools' shape (`SourceSound`): `audioUrl` (absolute) and the text of its
 * grapheme next to its phoneme. The phonics service names the URL `publicAudioUrl`; the tools never repeat that name.
 */
export const toolSoundSchema = z.object({
  id: z.string(),
  graphemeId: z.string(),
  graphemeText: z.string(),
  phoneme: z.object({ id: z.string(), label: z.string(), ipa: z.string().nullable() }),
  hasAudio: z.boolean(),
  audioUrl: z.string().nullable(),
  sortOrder: z.number(),
});

export const toToolSound = (sound: SoundView, graphemeText: string): z.infer<typeof toolSoundSchema> => ({
  id: sound.id,
  graphemeId: sound.graphemeId,
  graphemeText,
  phoneme: sound.phoneme,
  hasAudio: sound.hasAudio,
  audioUrl: sound.publicAudioUrl,
  sortOrder: sound.sortOrder,
});

/** A grapheme as the write tools answer it: its sounds in the tool shape. */
export const toToolGrapheme = (grapheme: GraphemeView) => ({ ...grapheme, sounds: grapheme.sounds.map((sound) => toToolSound(sound, grapheme.text)) });

/** A word as the write tools answer it: `audioUrl`, and each segment's sound in the tool shape. */
export const toToolWord = ({ publicAudioUrl, ...word }: WordView) => ({
  ...word,
  audioUrl: publicAudioUrl,
  segments: word.segments.map((segment) => ({ position: segment.position, sound: toToolSound(segment.sound, segment.sound.graphemeText) })),
});
