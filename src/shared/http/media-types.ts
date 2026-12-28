// Media rules shared by the features that store audio and images (phonics, the language library): the accepted types,
// the per-file limit, and the multipart and download helpers of their routes.
import { createHash } from 'node:crypto';
import type { Request, Response } from 'express';
import { z } from 'zod';
import type { StoredObject } from '@/shared/storage/object-store';
import { BadRequestError, UnsupportedMediaTypeError } from './errors';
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

const startsWith = (head: Uint8Array, offset: number, text: string): boolean =>
  Array.from(text).every((char, i) => head[offset + i] === char.charCodeAt(0));

/** Does the file's first bytes (at least 12 are read) look like the audio type? */
const AUDIO_SIGNATURES: Record<string, (head: Uint8Array) => boolean> = {
  // ID3 tag, or an MPEG frame sync (11 set bits: 0xFF then 0xE0..0xFF).
  'audio/mpeg': (head) => startsWith(head, 0, 'ID3') || (head[0] === 0xff && ((head[1] ?? 0) & 0xe0) === 0xe0),
  'audio/wav': (head) => startsWith(head, 0, 'RIFF') && startsWith(head, 8, 'WAVE'),
  'audio/ogg': (head) => startsWith(head, 0, 'OggS'),
  // EBML header (Matroska and WebM).
  'audio/webm': (head) => head[0] === 0x1a && head[1] === 0x45 && head[2] === 0xdf && head[3] === 0xa3,
};

/** Does the file's first bytes (at least 12 are read) look like the image type? (Git Issue #149) */
const IMAGE_SIGNATURES: Record<string, (head: Uint8Array) => boolean> = {
  // The eight-byte PNG signature: 0x89, "PNG", CR LF, SUB, LF.
  'image/png': (head) => head[0] === 0x89 && startsWith(head, 1, 'PNG\r\n\x1a\n'),
  // The start-of-image marker and the first marker's 0xFF.
  'image/jpeg': (head) => head[0] === 0xff && head[1] === 0xd8 && head[2] === 0xff,
  'image/webp': (head) => startsWith(head, 0, 'RIFF') && startsWith(head, 8, 'WEBP'),
};

const checkContent = (signatures: Record<string, (head: Uint8Array) => boolean>, type: MediaType, head: Uint8Array): void => {
  const matches = signatures[type.contentType];
  if (matches === undefined || !matches(head)) {
    throw new UnsupportedMediaTypeError(`The file's content is not ${type.contentType}: its first bytes do not match that format`);
  }
};

/**
 * Refuses (415) an audio file whose first bytes do not match its declared type, so a renamed or mislabelled file is
 * never stored. `type` comes from `mediaType('audio', ...)`; `head` is `UploadedFile.head`.
 */
export function checkAudioContent(type: MediaType, head: Uint8Array): void {
  checkContent(AUDIO_SIGNATURES, type, head);
}

/** The same for a picture (Git Issue #149): `type` comes from `mediaType('image', ...)`. */
export function checkImageContent(type: MediaType, head: Uint8Array): void {
  checkContent(IMAGE_SIGNATURES, type, head);
}

/** The accepted content types of a kind, for messages. */
export const acceptedTypes = (kind: MediaKind): string => Object.keys(EXTENSIONS[kind]).join(', ');

export interface MediaLimits {
  /** Bytes per file (default 5 MB). */
  media: number;
  /** Where uploads stream to before they are stored (default: the OS temp directory). */
  tempRoot?: string | undefined;
}

/** What a person or a token writes about a recording they send (Git Issue #39): trimmed, at most 500 characters; empty is none. */
export const audioNote = z
  .string()
  .normalize('NFC')
  .trim()
  .max(500)
  .transform((value) => (value === '' ? null : value));
const audioFields = z.object({ note: audioNote.nullable().default(null) });

/** The `note` field of a recording's multipart body; null without one. */
export const noteIn = (fields: Record<string, string>): string | null => audioFields.parse(fields).note;

/**
 * Reads the multipart body's single `file` part, hands it to `use` with the text fields, and always removes the
 * temporary file.
 */
export async function withFile<T>(req: Request, limits: MediaLimits, use: (file: UploadedFile, fields: Record<string, string>) => Promise<T>): Promise<T> {
  const parsed = await parseMultipart(req, {
    files: { file: limits.media },
    ...(limits.tempRoot ? { tempRoot: limits.tempRoot } : {}),
  });
  try {
    const file = parsed.files['file'];
    if (!file) throw new BadRequestError('Attach the file as the multipart field "file"');
    return await use(file, parsed.fields);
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

/**
 * Public files (games, no credential): a strong ETag from the bytes, so it is the same for every object-store driver
 * and changes with the file. Express's `send` keeps it and answers 304 when `If-None-Match` matches (spec 011 research
 * R1). The mount sets `Cache-Control: no-cache` and the CORS headers.
 */
export function sendPublicFile(res: Response, file: StoredObject): void {
  res.setHeader('ETag', `"${createHash('sha256').update(file.bytes).digest('base64url')}"`);
  res.type(file.contentType).send(asBuffer(file.bytes));
}
