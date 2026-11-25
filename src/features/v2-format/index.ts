// The v2 device file format (spec 026, CLT-202): the one definition of the files the app reads from the bucket.
// JSON Schemas: ./schema/*.schema.json; examples: ./examples/. No routes, no repository.
export {
  APP_URL_PATTERN,
  ITEM_ID_PATTERN,
  PACK_FILE_PATH_PATTERN,
  SLUG_PATTERN,
  appId,
  appKey,
  assertContentKey,
  iconPath,
  indexPath,
  languagePath,
  packFilePath,
  packManifestPath,
} from './v2-format.paths';
export { compareCodeUnits, compareIndexLanguages } from './v2-format.order';
export { DIRECTIONS, LANGUAGE_ASSET_TYPES, ORIENTATIONS, PACK_KINDS, SCHEMA_VERSION, USER_TYPES } from './v2-format.types';
export type {
  Direction,
  LanguageAssetType,
  Orientation,
  PackFile,
  PackKind,
  PackManifest,
  UserType,
  V2App,
  V2Icon,
  V2Index,
  V2IndexLanguage,
  V2LanguageAsset,
  V2LanguageFile,
  V2Pack,
} from './v2-format.types';
export { V2_SCHEMAS, createV2Validator } from './v2-format.validate';
export type { V2Check, V2FileKind, V2Issue, V2Validator } from './v2-format.validate';
