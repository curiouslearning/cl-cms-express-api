// Media rules shared by the features that store audio and images (phonics, the language library): the accepted types,
// the per-file limit, and the multipart and download helpers of their routes.
import type { Request, Response } from 'express';
import type { StoredObject } from '@/shared/storage/object-store';
import { BadRequestError } from './errors';
import { parseMultipart, type UploadedFile } from './multipart';

/** Every media file is at most 5 MB (phonics contract v1). */
export const DEFAULT_MEDIA_LIMIT = 5 * 1024 * 1024;

export type MediaKind = 'image' | 'audio';

/** Accepted content types and the lower-case extension each is stored under. */
export const EXTENSIONS: Record<MediaKind, Record<string, string>> = {
  image: { 'image/png': 'png', 'image/jpeg': 'jpg', 'image/webp': 'webp' },
  audio: { 'audio/mpeg': 'mp3', 'audio/wav': 'wav', 'audio/ogg': 'ogg', 'audio/webm': 'webm' },
};

/** Other names for accepted audio types: WAV and MP3 spellings, and how browsers label `.webm` files. */
const AUDIO_ALIASES: Record<string, string> = {
  'audio/mp3': 'audio/mpeg',
  'audio/x-wav': 'audio/wav',
  'audio/wave': 'audio/wav',
  'audio/vnd.wave': 'audio/wav',
  'video/webm': 'audio/webm',
};

export interface MediaType {
  contentType: string;
  extension: string;
}

/** The stored type of a declared part type (parameters such as `;codecs=opus` ignored), or undefined if refused. */
export function mediaType(kind: MediaKind, declared: string): MediaType | undefined {
  const base = (declared.split(';')[0] ?? '').trim().toLowerCase();
  const contentType = kind === 'audio' ? (AUDIO_ALIASES[base] ?? base) : base;
  const extension = EXTENSIONS[kind][contentType];
  return extension === undefined ? undefined : { contentType, extension };
}

/** The accepted content types of a kind, for messages. */
export const acceptedTypes = (kind: MediaKind): string => Object.keys(EXTENSIONS[kind]).join(', ');

export interface MediaLimits {
  /** Bytes per file (default 5 MB). */
  media: number;
  /** Where uploads stream to before they are stored (default: the OS temp directory). */
  tempRoot?: string | undefined;
}

/** Reads the multipart body's single `file` part, hands it to `use`, and always removes the temporary file. */
export async function withFile<T>(req: Request, limits: MediaLimits, use: (file: UploadedFile) => Promise<T>): Promise<T> {
  const parsed = await parseMultipart(req, {
    files: { file: limits.media },
    ...(limits.tempRoot ? { tempRoot: limits.tempRoot } : {}),
  });
  try {
    const file = parsed.files['file'];
    if (!file) throw new BadRequestError('Attach the file as the multipart field "file"');
    return await use(file);
  } finally {
    await parsed.cleanup();
  }
}

/** A Buffer view of the stored bytes (no copy). */
export const asBuffer = (bytes: Uint8Array): Buffer => Buffer.from(bytes.buffer, bytes.byteOffset, bytes.byteLength);

/** Files are only for signed-in users and change in place, so browsers revalidate every time. */
export function sendFile(res: Response, file: StoredObject): void {
  res.setHeader('Cache-Control', 'private, no-cache');
  res.type(file.contentType).send(asBuffer(file.bytes));
}
