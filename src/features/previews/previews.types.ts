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
