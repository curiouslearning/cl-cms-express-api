import { z } from 'zod';
import type { GraphemeView, SoundView, WordView } from '../library.tool-support';

/**
 * A sound as every tool shows it, the read tools' shape (`SourceSound`): `audioUrl` (absolute) and the text of its
 * grapheme next to its phoneme. The phonics service names the URL `publicAudioUrl` (the unauthenticated /api/public route);
 * no tool shows it: every tool output carries the authenticated route made absolute, the one the read tools give (a model
 * must never see two URLs for one asset, and a bearer token is what MCP clients hold).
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

/** The authenticated audio routes, absolute (`base` is the tool context's `publicBase`). */
const soundAudioUrl = (base: string, graphemeId: string, soundId: string): string => `${base}/api/graphemes/${graphemeId}/sounds/${soundId}/audio`;
const wordAudioUrl = (base: string, wordId: string): string => `${base}/api/words/${wordId}/audio`;

export const toToolSound = (sound: SoundView, graphemeText: string, base: string): z.infer<typeof toolSoundSchema> => ({
  id: sound.id,
  graphemeId: sound.graphemeId,
  graphemeText,
  phoneme: sound.phoneme,
  hasAudio: sound.hasAudio,
  audioUrl: sound.hasAudio ? soundAudioUrl(base, sound.graphemeId, sound.id) : null,
  sortOrder: sound.sortOrder,
});

/** A grapheme as the write tools answer it: its sounds in the tool shape. */
export const toToolGrapheme = (grapheme: GraphemeView, base: string) => ({ ...grapheme, sounds: grapheme.sounds.map((sound) => toToolSound(sound, grapheme.text, base)) });

/** A word as the write tools answer it: `audioUrl`, and each segment's sound in the tool shape. */
export const toToolWord = ({ publicAudioUrl: _public, ...word }: WordView, base: string) => ({
  ...word,
  audioUrl: word.hasAudio ? wordAudioUrl(base, word.id) : null,
  segments: word.segments.map((segment) => ({ position: segment.position, sound: toToolSound(segment.sound, segment.sound.graphemeText, base) })),
});
