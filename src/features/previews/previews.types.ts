import type { Channel } from '@/features/content-items';
import type { Orientation } from '@/features/engines';

/** Answer to "preview this language pack". Load `entryUrl` in a sandboxed iframe. */
export interface Preview {
  token: string;
  title: string;
  engineTitle: string;
  bookSlug: string | null;
  langCode: string;
  channel: Channel;
  orientation: Orientation;
  /** Query string from the engine's URL template, e.g. `?cr_lang=en`. */
  entryQuery: string;
  entryUrl: string;
  expiresAt: string;
  /** Ordered ZIP set: engine, optional book, language. */
  zips: { name: string; size: number }[];
}

/** A gameplay document, as the person picks one. */
export interface DraftContent {
  id: string;
  name: string;
}

/**
 * Answer to "play this game with the library as it is now" (Git Issue #57): a `Preview` without the old model's
 * channel, with the gameplay document that plays and every one that could.
 */
export interface DraftPreview extends Omit<Preview, 'channel'> {
  content: DraftContent;
  contents: DraftContent[];
}
