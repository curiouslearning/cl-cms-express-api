// The schema file of an uploaded engine ZIP (Git Issue #119). The ZIP is untrusted: only its index and the one entry
// are read, through the shared reader (strict names, CRC32 per entry), at most 5 MB of it, decoded as UTF-8 and parsed
// as JSON. Nothing in the ZIP is run; what it says is checked, never trusted.
import { findNul } from '@/shared/http/nul';
import { openZip, type ZipEntry, type ZipReader } from '@/shared/zip/zip-reader';

/** The file an engine ZIP may carry: the name the developer spec gives the schema next to the game's URL. */
export const SCHEMA_FILE = 'content-schema.json';

/** The most it may hold once unpacked: an imported schema's limit (the `/api/apps` body and the app-URL fetch). */
export const MAX_SCHEMA_FILE_BYTES = 5 * 1024 * 1024;

/** How deep in the ZIP it may sit: 0 is the root; one folder down covers a ZIP's single top folder. */
const MAX_DEPTH = 1;

/** Why the schema file cannot be used; the message is shown to the uploader. */
export class SchemaFileError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'SchemaFileError';
  }
}

const depthOf = (name: string): number => name.split('/').length - 1;
const isSchemaFile = (name: string): boolean =>
  (name === SCHEMA_FILE || name.endsWith(`/${SCHEMA_FILE}`)) && depthOf(name) <= MAX_DEPTH;

const tooLarge = (name: string): SchemaFileError =>
  new SchemaFileError(`${name} is too large: a schema file holds at most 5 MB`);

/** The entry's bytes, stopped as soon as they pass the limit (the index may understate them). */
const readCapped = async (reader: ZipReader, entry: ZipEntry): Promise<Buffer> => {
  const stream = await reader.openEntry(entry);
  const chunks: Buffer[] = [];
  let size = 0;
  for await (const chunk of stream) {
    const bytes = chunk as Buffer;
    size += bytes.byteLength;
    if (size > MAX_SCHEMA_FILE_BYTES) {
      stream.destroy();
      throw tooLarge(entry.name);
    }
    chunks.push(bytes);
  }
  return Buffer.concat(chunks);
};

/** UTF-8 (one leading BOM dropped) → JSON → an object without U+0000; anything else is refused. */
const parse = (name: string, bytes: Buffer): Record<string, unknown> => {
  let text: string;
  try {
    text = new TextDecoder('utf-8', { fatal: true }).decode(bytes);
  } catch {
    throw new SchemaFileError(`${name} is not UTF-8 text`);
  }
  let value: unknown;
  try {
    value = JSON.parse(text);
  } catch (error: unknown) {
    throw new SchemaFileError(`${name} is not JSON: ${error instanceof Error ? error.message : String(error)}`);
  }
  if (typeof value !== 'object' || value === null || Array.isArray(value)) {
    throw new SchemaFileError(`${name} must be a JSON object (a JSON Schema)`);
  }
  const [nul] = findNul(value, 1);
  if (nul !== undefined) {
    const at = nul.path.length === 0 ? 'its root' : nul.path.join('.');
    throw new SchemaFileError(`${name} cannot contain the NUL character (U+0000), found at ${at}`);
  }
  return value as Record<string, unknown>;
};

/**
 * The parsed `content-schema.json` of a ZIP on disk, or undefined when it has none at the root or one folder down. The
 * shallowest wins; two at that depth are refused. Throws `SchemaFileError` for a refused file; the reader's own errors
 * (an unreadable ZIP, a bad checksum) pass through.
 */
export async function readSchemaFile(zipPath: string, open: (path: string) => Promise<ZipReader> = openZip): Promise<Record<string, unknown> | undefined> {
  const reader = await open(zipPath);
  try {
    const candidates = (await reader.entries()).filter((entry) => isSchemaFile(entry.name));
    const shallowest = Math.min(...candidates.map((entry) => depthOf(entry.name)));
    const found = candidates.filter((entry) => depthOf(entry.name) === shallowest);
    const [entry, other] = found;
    if (entry === undefined) return undefined;
    if (other !== undefined) {
      throw new SchemaFileError(`The ZIP holds more than one content-schema.json (${found.map((e) => e.name).join(', ')})`);
    }
    if (entry.isEncrypted) throw new SchemaFileError(`${entry.name} is encrypted`);
    if (entry.isSymlink) throw new SchemaFileError(`${entry.name} is a link, not a file`);
    if (entry.uncompressedSize > MAX_SCHEMA_FILE_BYTES) throw tooLarge(entry.name);
    return parse(entry.name, await readCapped(reader, entry));
  } finally {
    reader.close();
  }
}
