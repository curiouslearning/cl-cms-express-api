// Bucket path rules of the v2 format (spec 026, CLT-202 AC8). This is the only place these paths are written: every
// writer and reader builds them here. All paths are relative to the environment's bucket base URL (D3).

/** A content item id (a UUID) or a language code: one path segment that cannot leave its folder. */
const SEGMENT = /^[A-Za-z0-9][A-Za-z0-9_-]*$/;

const segment = (what: string, value: string): string => {
  if (!SEGMENT.test(value)) throw new Error(`Invalid ${what} for a bucket path: "${value}"`);
  return value;
};

/** `static/v2/index.json`: the list of published languages. */
export const indexPath = (): string => 'static/v2/index.json';

/** `static/v2/languages/<code>.json`: the apps of one language. */
export const languagePath = (code: string): string => `static/v2/languages/${segment('language code', code)}.json`;

/** `static/packs/<id>/manifest.json`: the per-pack file list. */
export const packManifestPath = (id: string): string => `static/packs/${segment('pack id', id)}/manifest.json`;

/**
 * `static/packs/<id>/files/<rel>`: one extracted file of a pack. A leading `/` in `rel` is dropped (pack manifests may
 * list `/index.html`); an empty path, a backslash, or an empty, `.` or `..` segment is refused.
 */
export const packFilePath = (id: string, rel: string): string => {
  const path = rel.replace(/^\/+/, '');
  const parts = path.split('/');
  if (path === '' || path.includes('\\') || parts.some((part) => part === '' || part === '.' || part === '..')) {
    throw new Error(`Invalid pack file path: "${rel}"`);
  }
  return `static/packs/${segment('pack id', id)}/files/${path}`;
};

/** `static/icons/<id>.png`: an app icon. */
export const iconPath = (id: string): string => `static/icons/${segment('icon id', id)}.png`;

/** App key: `<engine>` or `<engine>:<book>`. Engine and book slugs never contain `:`. */
export const appKey = (engine: string, book: string | null): string => (book === null ? engine : `${engine}:${book}`);

/** App id: `<appKey>::<langCode>`, e.g. `ftm::spanish` or `crwp:cat::spanish`. Readers never parse it. */
export const appId = (engine: string, book: string | null, langCode: string): string =>
  `${appKey(engine, book)}::${langCode}`;
