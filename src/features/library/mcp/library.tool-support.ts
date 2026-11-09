import { NotFoundError, ValidationError } from '@/shared/http/errors';
import type { AssetType } from '@/shared/data/asset-registry';
import type { LibraryReadService } from '../library.read.service';
import type { SentencesService, SyllablesService } from '../library.service';
import type { SnapshotsService } from '../library.snapshots.service';
import type { AssetRef } from './library.tool-schemas';

/** A live registry row, as the key lookup returns it. */
export interface RegistryAsset {
  id: string;
  key: string;
  type: AssetType;
  languageCode: string;
}

/** The library services the tools call (the service layer, never a REST route). */
export interface LibraryToolServices {
  read: LibraryReadService;
  snapshots: SnapshotsService;
  syllables: SyllablesService;
  sentences: SentencesService;
}

export interface LibraryToolDeps {
  library: LibraryToolServices;
  /** Supplied by the languages feature (wired in src/app.ts). */
  languageExists: (code: string) => Promise<boolean>;
  /** The live registry row with this key (src/app.ts wires the library repository's `findAssetByKey`). */
  findAssetByKey: (key: string) => Promise<RegistryAsset | undefined>;
}

/** A 400-class error naming the input field, as the REST layer raises them. */
export const invalidField = (path: string, message: string): ValidationError => new ValidationError(message, [{ path: [path], message }]);

/** An unknown `language` is a VALIDATION error on that field, never an empty result. */
export async function requireLanguage(deps: Pick<LibraryToolDeps, 'languageExists'>, language: string): Promise<void> {
  if (!(await deps.languageExists(language))) throw invalidField('language', `Unknown language "${language}"`);
}

/** An asset reference to the asset's id: an `id` as it is, a `key` through the registry (NOT_FOUND when unknown or retired). */
export async function resolveAssetId(deps: Pick<LibraryToolDeps, 'findAssetByKey'>, ref: AssetRef): Promise<string> {
  if (ref.id !== undefined) return ref.id;
  const row = ref.key === undefined ? undefined : await deps.findAssetByKey(ref.key);
  if (!row) throw new NotFoundError(`Library asset with key "${ref.key ?? ''}" not found`);
  return row.id;
}

/** Library audio and image links are paths on this API; tool results carry them absolute (`ctx.publicBase`). */
export const absoluteUrl = (base: string, url: string | null): string | null => (url === null || !url.startsWith('/') ? url : `${base}${url}`);
