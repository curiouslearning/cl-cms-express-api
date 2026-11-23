// TypeScript types of the v2 device files (spec 026, CLT-202). The JSON Schema files in `schema/` are the contract; the
// drift test (`__tests__/v2-format.drift.feature`) keeps these types equal to them.

export const SCHEMA_VERSION = 2 as const;
export const DIRECTIONS = ['ltr', 'rtl'] as const;
export const ORIENTATIONS = ['portrait', 'landscape', 'auto'] as const;
export const USER_TYPES = ['child', 'parent', 'both'] as const;
export const PACK_KINDS = ['engine', 'core', 'lang'] as const;

export type Direction = (typeof DIRECTIONS)[number];
export type Orientation = (typeof ORIENTATIONS)[number];
export type UserType = (typeof USER_TYPES)[number];
export type PackKind = (typeof PACK_KINDS)[number];

/** One published language in `static/v2/index.json`. */
export interface V2IndexLanguage {
  code: string;
  name: string;
  nativeName: string;
  englishName: string;
  script: string;
  direction: Direction;
  /** Visible apps in the language file (>= 1). */
  appCount: number;
}

/** `static/v2/index.json`. `languages` is sorted with `compareIndexLanguages` (`englishName` ignoring case and accents, then `code`). */
export interface V2Index {
  schemaVersion: typeof SCHEMA_VERSION;
  revision: number;
  /** ISO 8601 UTC, e.g. `2026-11-13T10:00:00.000Z`. */
  publishedAt: string;
  languages: V2IndexLanguage[];
}

/** An app icon in the bucket. */
export interface V2Icon {
  /** `static/icons/<id>.png`, relative to the bucket base URL. */
  path: string;
  size: number;
  sha256: string;
}

/** One pack an app needs; its files are found at `static/packs/<id>/manifest.json`. */
export interface V2Pack {
  kind: PackKind;
  /** The content item id. */
  id: string;
  /** Total bytes of the extracted files. */
  size: number;
}

/** One app of a language, in display order. */
export interface V2App {
  /** `<engine>[:<book>]::<langCode>`; readers treat it as an opaque label. */
  id: string;
  engine: string;
  book: string | null;
  title: string;
  /** Full URL of the hosted game, from the engine's URL template. */
  url: string;
  orientation: Orientation;
  userType: UserType;
  cacheable: boolean;
  icon: V2Icon;
  packs: V2Pack[];
}

/** `static/v2/languages/<code>.json`. */
export interface V2LanguageFile {
  schemaVersion: typeof SCHEMA_VERSION;
  revision: number;
  langCode: string;
  apps: V2App[];
}

/** One extracted file of a pack (identical to the app's `PackFile`). */
export interface PackFile {
  path: string;
  size: number;
  md5: string;
  sha256: string;
}

/** `static/packs/<id>/manifest.json` (identical to the app's `PackManifest`). */
export interface PackManifest {
  itemId: string;
  version: number;
  patchVersion: string;
  /** The entry file (e.g. `index.html`) inside the pack; `""` when the pack has none (spec 028 decision A). */
  indexRel: string;
  files: PackFile[];
  totalBytes: number;
}
