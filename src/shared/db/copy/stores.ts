import { z } from 'zod';
import type { ObjectStoreConfig } from '@/shared/storage/object-store-config';
import { DB_EXIT, DbCommandError } from '../exit-codes';

/**
 * The stores a copy command reads or writes, as the configuration names them (Git Issue #105, finding (b)): the
 * driver and the bucket (or, for the local driver, the folder). The reports print them, the bundle records the
 * source's, and the load refuses stores that are not meant for the marked target.
 */

export const storeDescriptionSchema = z.object({ driver: z.enum(['local', 'gcs']), name: z.string().min(1) });
export type StoreDescription = z.infer<typeof storeDescriptionSchema>;

export const storesSchema = z.object({ uploads: storeDescriptionSchema, content: storeDescriptionSchema });
export type Stores = z.infer<typeof storesSchema>;

/** `--uploads-bucket` and `--content-bucket`: the buckets the operator says the load writes to. */
export interface BucketFlags {
  uploads?: string;
  content?: string;
}

export const describeStoreConfig = (config: ObjectStoreConfig): StoreDescription =>
  config.driver === 'gcs' ? { driver: 'gcs', name: config.bucket } : { driver: 'local', name: config.dir };

const label = (store: StoreDescription): string => (store.driver === 'gcs' ? `gcs bucket ${store.name}` : `local folder ${store.name}`);

/** The report lines naming the stores. */
export const storeLines = (stores: Stores): string[] => [`uploads store: ${label(stores.uploads)}`, `content store: ${label(stores.content)}`];

const STORES = ['uploads', 'content'] as const;

/**
 * Refuses (exit 5) a target whose stores are not the ones meant for it, before anything is written:
 * - a marked database is a deployment, and deployments keep their files in GCS: the local driver is refused for it;
 *   it is refused on any target for a store the bundle's source kept in GCS (review of #106);
 * - the gcs driver needs `--uploads-bucket` and `--content-bucket` equal to the configured buckets, typed by the
 *   operator, so a wrong settings file cannot pass by accident; with the local driver they are refused;
 * - a target bucket may not be a bucket the bundle's files came from.
 */
export function checkTargetStores({
  stores,
  marker,
  buckets,
  source,
}: {
  stores: Stores;
  marker: string | null;
  buckets: BucketFlags;
  source: Stores;
}): void {
  const problems: string[] = [];
  for (const name of STORES) {
    const store = stores[name];
    const given = buckets[name];
    const flag = `--${name}-bucket`;
    if (store.driver === 'local') {
      if (marker !== null) {
        problems.push(
          `the target database is marked "${marker}" but its ${name} store is the local folder ${store.name}: a deployment keeps its files in its GCS buckets (OBJECT_STORE_DRIVER=gcs)`,
        );
      }
      // A database migrated without CMS_DEPLOYMENT is unmarked: the source's GCS buckets still say the target is a
      // real environment (review of #106). A trial from local folders may load into local folders.
      if (source[name].driver === 'gcs') {
        problems.push(`the ${name} store is the local folder ${store.name} but the bundle's ${name} files came from the GCS bucket ${source[name].name}: load into GCS buckets`);
      }
      if (given !== undefined) problems.push(`${flag} ${given} was given but the ${name} store is the local folder ${store.name}`);
      continue;
    }
    if (given === undefined) problems.push(`the ${name} store is the GCS bucket ${store.name}: confirm it with ${flag} ${store.name}`);
    else if (given !== store.name) problems.push(`${flag} ${given} does not match the configured ${name} bucket ${store.name}`);
    if (STORES.some((other) => source[other].driver === 'gcs' && source[other].name === store.name)) {
      problems.push(`the ${name} bucket ${store.name} is the one the bundle's files came from`);
    }
  }
  if (problems.length > 0) {
    throw new DbCommandError(`the target's stores are not the ones meant for it: ${problems.join('; ')}; nothing was written`, DB_EXIT.deployment);
  }
}
