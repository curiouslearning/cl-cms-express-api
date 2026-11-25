/**
 * The stored files of one library asset (CLT-130): the bytes of those whose size is known, and how many have no known
 * size (stored before sizes were kept). An asset without files is `{ bytes: 0, unknown: 0 }`.
 */
export interface FileBytes {
  bytes: number;
  unknown: number;
}

/** Totals the files that exist (a key is set); a file without a size counts as unknown, never as 0 bytes. */
export function totalFiles(files: readonly { key: string | null; bytes: number | null }[]): FileBytes {
  let bytes = 0;
  let unknown = 0;
  for (const file of files) {
    if (file.key === null) continue;
    if (file.bytes === null) unknown += 1;
    else bytes += file.bytes;
  }
  return { bytes, unknown };
}
