// Deleting a version's public files (spec 035, CLT-213 FR-012): its pack folder and its icon in the content bucket.
import { iconPath, packManifestPath } from '@/features/v2-format';
import type { Logger } from '@/shared/http/logging';
import type { ObjectStore } from '@/shared/storage/object-store';
import { runPool } from './content-items.packs';

/** How many public files are deleted at once (as many as Publish's existence checks). */
export const PUBLIC_DELETES_AT_ONCE = 8;

const messageOf = (error: unknown): string => (error instanceof Error ? error.message : String(error));

/**
 * Deletes `static/packs/<id>/` (listed by prefix) and `static/icons/<id>.png`: the manifest first, so Publish's
 * existence check sees the pack as missing at once; then the rest of the folder, at most `concurrency` at once; then
 * the icon. Deletes are idempotent. A failure is logged (`warn`, with the key) and makes the answer false; this never
 * throws. When the folder cannot be listed or the manifest cannot be deleted, nothing else is deleted.
 */
export async function deletePublicFiles(
  store: Pick<ObjectStore, 'list' | 'delete'>,
  itemId: string,
  { logger, concurrency = PUBLIC_DELETES_AT_ONCE }: { logger: Pick<Logger, 'warn'>; concurrency?: number },
): Promise<boolean> {
  const manifest = packManifestPath(itemId);
  const folder = manifest.slice(0, manifest.length - 'manifest.json'.length);
  const remove = async (key: string): Promise<boolean> => {
    try {
      await store.delete(key);
      return true;
    } catch (error: unknown) {
      logger.warn('could not delete a public file of a deleted pack version', { key, itemId, error: messageOf(error) });
      return false;
    }
  };

  let keys: string[];
  try {
    keys = await store.list(folder);
  } catch (error: unknown) {
    logger.warn('could not list the public files of a deleted pack version', { key: folder, itemId, error: messageOf(error) });
    return false;
  }
  if (keys.includes(manifest) && !(await remove(manifest))) return false;
  let allGone = true;
  await runPool(
    keys.filter((key) => key !== manifest),
    concurrency,
    async (key) => {
      if (!(await remove(key))) allGone = false;
    },
  );
  return (await remove(iconPath(itemId))) && allGone;
}
