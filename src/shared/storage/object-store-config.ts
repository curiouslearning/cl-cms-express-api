import { createGcsObjectStore, openGcsBucket, type GcsBucket } from './gcs-object-store';
import { createLocalObjectStore, type ObjectKeyRule, type ObjectSeed, type ObjectStore } from './object-store';

/** `OBJECT_STORE_DRIVER` values: files on local disk (development) or in a GCS bucket (deployed environments). */
export const OBJECT_STORE_DRIVERS = ['local', 'gcs'] as const;
export type ObjectStoreDriver = (typeof OBJECT_STORE_DRIVERS)[number];

export type ObjectStoreConfig = { driver: 'local'; dir: string } | { driver: 'gcs'; bucket: string };

export interface ConfiguredObjectStoreOptions {
  /** Objects to create when missing (mock fixtures); only the local driver writes them, never a real bucket. */
  seed?: ObjectSeed;
  /** Opens a bucket by name (default: the official client with Application Default Credentials). */
  openBucket?: (name: string) => Promise<GcsBucket>;
  /** The store's key rule (default: the strict uploads rule, `assertObjectKey`). */
  assertKey?: ObjectKeyRule;
}

/** The object store the configuration names, for the server and the db scripts alike. */
export async function createConfiguredObjectStore(
  config: ObjectStoreConfig,
  { seed = {}, openBucket = openGcsBucket, assertKey }: ConfiguredObjectStoreOptions = {},
): Promise<ObjectStore> {
  const options = assertKey ? { assertKey } : {};
  if (config.driver === 'gcs') return createGcsObjectStore(await openBucket(config.bucket), options);
  return createLocalObjectStore(config.dir, seed, options);
}

/** The name a publish records as its revision's bucket (spec 032): the GCS bucket's name, or `local` for a folder. */
export const contentTargetOf = (config: ObjectStoreConfig): string => (config.driver === 'gcs' ? config.bucket : 'local');

/** "the local directory data/objects" / "the GCS bucket cms-files": names the store in reports. */
export const describeObjectStore = (config: ObjectStoreConfig): string =>
  config.driver === 'gcs' ? `the GCS bucket ${config.bucket}` : `the local directory ${config.dir}`;
