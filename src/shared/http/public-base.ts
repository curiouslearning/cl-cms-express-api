import type { Request } from 'express';

/**
 * The origin of every public URL the API hands out (a content's `publicUrl`, a sound's or word's `publicAudioUrl`):
 * PUBLIC_API_BASE when set, else the request's protocol and host (which honour TRUST_PROXY).
 */
export const publicBaseOf = (req: Request, publicApiBase: string | undefined): string =>
  publicApiBase ?? `${req.protocol}://${req.host}`;
