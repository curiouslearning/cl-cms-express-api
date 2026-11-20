import { readFile } from 'node:fs/promises';
import { strFromU8, unzipSync } from 'fflate';

/** The file an engine or book ZIP may carry (D4). */
export const REQUIREMENTS_FILE = 'asset-requirements.json';

/** How deep in the ZIP the file may sit: 0 is the root. PIN: the root, or one folder down (a ZIP's single top folder). */
const MAX_DEPTH = 1;

/** The most a requirements file may hold once unpacked (finding 1). A real one is a few kilobytes. */
const MAX_FILE_BYTES = 1024 * 1024;

/**
 * The most it may take packed. A ZIP can understate the unpacked size, so this also bounds what unpacking can cost:
 * deflate packs at most about 1,000 to 1, so 64 kB unpacks to some 66 MB at worst. PIN: the spec should unpack with a
 * cap on what comes out instead.
 */
const MAX_COMPRESSED_BYTES = 64 * 1024;

const depthOf = (name: string): number => name.split('/').length - 1;

const isRequirementsFile = (name: string): boolean =>
  (name === REQUIREMENTS_FILE || name.endsWith(`/${REQUIREMENTS_FILE}`)) && depthOf(name) <= MAX_DEPTH;

const tooLarge = (name: string): Error =>
  new Error(`${name} is too large: a requirements file holds at most 1 MB, and takes at most 64 kB in the ZIP`);

/**
 * The parsed `asset-requirements.json` of a ZIP on disk, or undefined when it has none. Only that file is unpacked, and
 * only when its sizes are within the limits (finding 1). Throws when the ZIP can't be read, the file is too large, or it
 * isn't JSON. PIN: the whole ZIP is read into memory, as previews do (N3: the spec should read only its index and the
 * one entry).
 */
export async function readRequirementsFile(zipPath: string): Promise<unknown> {
  const oversized: string[] = [];
  const files = unzipSync(await readFile(zipPath), {
    filter: (entry) => {
      if (!isRequirementsFile(entry.name)) return false;
      // `originalSize` is what the ZIP says the file unpacks to; `size` is what it takes packed.
      if (entry.originalSize > MAX_FILE_BYTES || entry.size > MAX_COMPRESSED_BYTES) {
        oversized.push(entry.name);
        return false;
      }
      return true;
    },
  });
  const [refused] = oversized;
  if (refused !== undefined) throw tooLarge(refused);
  const [name] = Object.keys(files).sort((a, b) => depthOf(a) - depthOf(b));
  const bytes = name === undefined ? undefined : files[name];
  if (name === undefined || bytes === undefined) return undefined;
  // What came out, in case the ZIP understated it.
  if (bytes.byteLength > MAX_FILE_BYTES) throw tooLarge(name);
  return JSON.parse(strFromU8(bytes)) as unknown;
}
