// Bucket path rules of the v2 format (spec 026, CLT-202 AC8). This is the only place these paths are written: every
// writer and reader builds them here. All paths are relative to the environment's bucket base URL (D3).
//
// The patterns below are the same strings as the JSON Schemas' `pattern`s (a test keeps them equal), so a value the
// schema accepts is a value these helpers accept, and the other way round.

/** A content item id (a UUID): one path segment that cannot leave its folder. Schema: `$defs/itemId`. */
export const ITEM_ID_PATTERN = '^[A-Za-z0-9][A-Za-z0-9_-]*$';

/** A language code, engine slug or book slug: lowercase letters, digits and hyphens, never `:`. Schema: `$defs/slug`. */
export const SLUG_PATTERN = '^[a-z0-9][a-z0-9-]*$';

/**
 * An app's game URL: `http://` or `https://` (lower case) and then no whitespace and no `{` or `}` (an unfilled
 * placeholder). Schema: `$defs/app/properties/url`.
 */
export const APP_URL_PATTERN = String.raw`^https?://[^\s{}]+$`;

/**
 * One segment of a file path inside a pack: not empty, not only dots (`.`, `..`, `...`), and no `/`, `\`, control
 * character (C0, DEL, C1), `?` or `#`.
 */
const FILE_SEGMENT = String.raw`(?!\.+(?:/|$))[^/\\\u0000-\u001f\u007f-\u009f?#]+`;

/** A file path inside a pack: relative (no leading `/`), segments as above. Schema: `$defs/filePath`. */
export const PACK_FILE_PATH_PATTERN = `^${FILE_SEGMENT}(?:/${FILE_SEGMENT})*$`;

const ITEM_ID = new RegExp(ITEM_ID_PATTERN, 'u');
const SLUG = new RegExp(SLUG_PATTERN, 'u');
const PACK_FILE_PATH = new RegExp(PACK_FILE_PATH_PATTERN, 'u');

const check = (rule: RegExp, what: string, value: string): string => {
  if (!rule.test(value)) throw new Error(`Invalid ${what}: "${value}"`);
  return value;
};

const itemId = (what: string, value: string): string => check(ITEM_ID, `${what} for a bucket path`, value);
const slug = (what: string, value: string): string => check(SLUG, what, value);

/** The longest object name GCS accepts, in UTF-8 bytes. */
const MAX_CONTENT_KEY_BYTES = 1024;

/**
 * The key rule of the public content store (spec 028, research R7c): `static/` followed by a path that follows the pack
 * file path rule ({@link PACK_FILE_PATH_PATTERN}: upper case, spaces and non-ASCII allowed), at most 1024 bytes in
 * UTF-8. Every path these helpers build passes it. Throws `Invalid object key "<key>"`, like the uploads store's rule.
 */
export const assertContentKey = (key: string): void => {
  if (
    !key.startsWith('static/') ||
    !PACK_FILE_PATH.test(key.slice('static/'.length)) ||
    Buffer.byteLength(key, 'utf8') > MAX_CONTENT_KEY_BYTES
  ) {
    throw new Error(`Invalid object key "${key}"`);
  }
};

/** `static/v2/index.json`: the list of published languages. */
export const indexPath = (): string => 'static/v2/index.json';

/** `static/v2/languages/<code>.json`: the apps of one language. The code is a slug (`spanish`, never `Spanish`). */
export const languagePath = (code: string): string =>
  `static/v2/languages/${slug('language code for a bucket path', code)}.json`;

/** `static/packs/<id>/manifest.json`: the per-pack file list. */
export const packManifestPath = (id: string): string => `static/packs/${itemId('pack id', id)}/manifest.json`;

/**
 * `static/packs/<id>/files/<rel>`: one extracted file of a pack. A leading `/` in `rel` is dropped (pack manifests from
 * the POC may list `/index.html`); the rest must match {@link PACK_FILE_PATH_PATTERN}.
 */
export const packFilePath = (id: string, rel: string): string => {
  const path = rel.replace(/^\/+/, '');
  if (!PACK_FILE_PATH.test(path)) throw new Error(`Invalid pack file path: "${rel}"`);
  return `static/packs/${itemId('pack id', id)}/files/${path}`;
};

/** `static/icons/<id>.png`: an app icon. */
export const iconPath = (id: string): string => `static/icons/${itemId('icon id', id)}.png`;

/** App key: `<engine>` or `<engine>:<book>`. Engine and book must be slugs, so they never contain `:`. */
export const appKey = (engine: string, book: string | null): string => {
  slug('engine slug', engine);
  return book === null ? engine : `${engine}:${slug('book slug', book)}`;
};

/** App id: `<appKey>::<langCode>`, e.g. `ftm::spanish` or `crwp:cat::spanish`. Readers never parse it. */
export const appId = (engine: string, book: string | null, langCode: string): string =>
  `${appKey(engine, book)}::${slug('language code', langCode)}`;
