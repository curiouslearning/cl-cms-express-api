import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { assertContentKey } from '@/features/v2-format';
import { createMemoryObjectStore, type ObjectStore } from '@/shared/storage/object-store';
import type { Stores } from '../copy/stores';
import { createMemoryCopyTables, type Row } from '../copy/tables';

/**
 * A small source environment for the copy scenarios (spec 084): three languages (en, fr and the QA language qa), library
 * rows with pictures and recordings, an engine with a language pack (extracted, with an icon), gameplay documents, and
 * rows of tables that stay behind. Everything in memory.
 */
const at = '2026-12-01T10:00:00.000+00:00';

/** The API bases (PUBLIC_API_BASE) of the source and the target (Git Issue #105, finding (a)). */
export const SOURCE_API_BASE = 'https://test.example.org';
export const TARGET_API_BASE = 'https://prod.example.org';
const bytes = (text: string): Uint8Array => new TextEncoder().encode(text);

export const sourceRows = (): Record<string, Row[]> => ({
  languages: ['en', 'fr', 'qa'].map((code) => ({ code, display_name: code, created_at: at, status: 'active' })),
  graphemes: [
    { id: 'g-fr', language_code: 'fr', text: 'a', image_key: 'graphemes/g-fr/image.png', created_at: at },
    { id: 'g-qa', language_code: 'qa', text: 'a', image_key: 'graphemes/g-qa/image.png', created_at: at },
    { id: 'g-en', language_code: 'en', text: 'b', image_key: null, created_at: at },
  ],
  phonemes: [{ id: 'p-fr', language_code: 'fr', label: 'a' }],
  grapheme_sounds: [
    { id: 's-fr', grapheme_id: 'g-fr', phoneme_id: 'p-fr', audio_key: 'graphemes/g-fr/sounds/s-fr/audio.mp3', sort_order: 0 },
    { id: 's-qa', grapheme_id: 'g-qa', phoneme_id: 'p-fr', audio_key: 'graphemes/g-qa/sounds/s-qa/audio.mp3', sort_order: 0 },
  ],
  words: [{ id: 'w-fr', language_code: 'fr', text: 'ami', audio_key: 'words/w-fr/audio.mp3', tags: ['a'] }],
  word_segments: [{ word_id: 'w-fr', position: 0, sound_id: 's-fr' }],
  ui_texts: [{ id: 'u-en', language_code: 'en', ui_key: 'common.ok', text: 'OK', audio_key: null }],
  library_assets: [{ id: 'a-fr', language_code: 'fr', asset_type: 'word', key: 'ami', text: 'ami' }],
  engine_slugs: [{ slug: 'ftm', created_at: at }],
  engines: [{ slug: 'ftm', title: 'FTM', cacheable: true, created_at: at }],
  engine_requirement_versions: [{ id: 'r1', engine_slug: 'ftm', core_slug: '', revision: 1, rules: [], created_at: at }],
  requirement_activations: [{ id: 'ra1', engine_slug: 'ftm', core_slug: '', version_id: 'r1', revision: 1, previous_revision: null, seq: 1 }],
  content_items: [
    { id: 'c-engine', kind: 'engine', engine_slug: 'ftm', lang_code: '', storage_key: 'zips/ftm-core-v1-aaaaaaaa.zip', icon_storage_key: null, pack_bytes: 3, seq: 1 },
    { id: 'c-fr', kind: 'lang', engine_slug: 'ftm', lang_code: 'fr', storage_key: 'zips/ftm-lang-fr-v1-bbbbbbbb.zip', icon_storage_key: 'icons/ftm___fr-v1-bbbbbbbb.png', pack_bytes: 5, seq: 2 },
    { id: 'c-qa', kind: 'lang', engine_slug: 'ftm', lang_code: 'qa', storage_key: 'zips/ftm-lang-qa-v1-cccccccc.zip', icon_storage_key: null, pack_bytes: null, seq: 3 },
  ],
  content_item_versions: [{ kind: 'lang', engine_slug: 'ftm', book_slug: '', lang_code: 'fr', last_version: 1 }],
  apps: [{ id: 'app-1', name: 'FTM', engine_slug: 'ftm', schema: { type: 'object' } }],
  app_contents: [
    { id: 'ac-fr', app_id: 'app-1', name: 'levels', lang_code: 'fr', data: { levels: [1, 2] } },
    { id: 'ac-qa', app_id: 'app-1', name: 'levels', lang_code: 'qa', data: { levels: [] } },
  ],
  app_content_versions: [
    {
      id: 'acv-fr',
      content_id: 'ac-fr',
      app_id: 'app-1',
      data: { levels: [1, 2], word: { type: 'word', id: 'w-fr' }, linkUrl: `${SOURCE_API_BASE}/keep` },
      // The word reference resolved with the source's API base; `linkUrl` is authored, outside any reference.
      resolved: { levels: [1, 2], word: { id: 'w-fr', text: 'ami', audioUrl: `${SOURCE_API_BASE}/api/words/w-fr/audio` }, linkUrl: `${SOURCE_API_BASE}/keep` },
      seq: 1,
    },
    { id: 'acv-qa', content_id: 'ac-qa', app_id: 'app-1', data: { levels: [] }, seq: 2 },
  ],
  app_content_references: [
    { content_version_id: 'acv-fr', content_id: 'ac-fr', schema_id: 's-1', path: '/word', ref_type: 'word', target_id: 'w-fr', fingerprint: 'f' },
  ],
  language_app_overrides: [{ lang_code: 'fr', app_key: 'ftm', state: 'off' }],
  // Tables that stay behind.
  users: [{ email: 'editor@example.org', role: 'admin' }],
  sessions: [{ id: 'sess', email: 'editor@example.org' }],
  mcp_tokens: [{ id: 't1', token_hash: 'x' }],
  revisions: [{ number: 1, state: 'published' }],
});

/** Version 1 of a word's recording (Git Issue #39). */
export const audioVersion = (wordId: string, languageCode: string, key: string): Row => ({ id: `v-${wordId}`, asset_id: wordId, asset_type: 'word', language_code: languageCode, version: 1, object_key: key });

/** The word "w-fr" with the recording it serves and one it served before, as versions (Git Issue #39). */
export const withEarlierRecording = (rows: Record<string, Row[]>): Record<string, Row[]> => ({
  ...rows,
  library_audio_versions: [
    { ...audioVersion('w-fr', 'fr', 'words/w-fr/audio.mp3'), id: 'v-now', version: 2 },
    { ...audioVersion('w-fr', 'fr', 'words/w-fr/audio/earlier.mp3'), id: 'v-earlier' },
  ],
});

export const sourceUploads = (): ObjectStore =>
  createMemoryObjectStore({
    'graphemes/g-fr/image.png': { bytes: bytes('png-fr'), contentType: 'image/png' },
    'graphemes/g-qa/image.png': { bytes: bytes('png-qa'), contentType: 'image/png' },
    'graphemes/g-fr/sounds/s-fr/audio.mp3': { bytes: bytes('mp3-s-fr'), contentType: 'audio/mpeg' },
    'graphemes/g-qa/sounds/s-qa/audio.mp3': { bytes: bytes('mp3-s-qa'), contentType: 'audio/mpeg' },
    'words/w-fr/audio.mp3': { bytes: bytes('mp3-w-fr'), contentType: 'audio/mpeg' },
    'zips/ftm-core-v1-aaaaaaaa.zip': { bytes: bytes('zip-engine'), contentType: 'application/zip' },
    'zips/ftm-lang-fr-v1-bbbbbbbb.zip': { bytes: bytes('zip-fr'), contentType: 'application/zip' },
    'zips/ftm-lang-qa-v1-cccccccc.zip': { bytes: bytes('zip-qa'), contentType: 'application/zip' },
    'icons/ftm___fr-v1-bbbbbbbb.png': { bytes: bytes('icon-fr'), contentType: 'image/png' },
    'health/probe': { bytes: bytes('ok'), contentType: 'text/plain' },
  });

export const PACK_CACHE = 'public, max-age=31536000, immutable';

export const sourceContent = (): ObjectStore =>
  createMemoryObjectStore(
    {
      'static/packs/c-engine/manifest.json': { bytes: bytes('{"engine":1}'), contentType: 'application/json', cacheControl: PACK_CACHE },
      'static/packs/c-engine/files/index.html': { bytes: bytes('<html>'), contentType: 'text/html', cacheControl: PACK_CACHE },
      'static/packs/c-fr/manifest.json': { bytes: bytes('{"fr":1}'), contentType: 'application/json', cacheControl: PACK_CACHE },
      'static/packs/c-fr/files/a.png': { bytes: bytes('a-png'), contentType: 'image/png', cacheControl: PACK_CACHE },
      'static/icons/c-fr.png': { bytes: bytes('icon-fr'), contentType: 'image/png', cacheControl: PACK_CACHE },
      'static/v2/index.json': { bytes: bytes('{"languages":[]}'), contentType: 'application/json', cacheControl: 'public, max-age=60' },
    },
    { assertKey: assertContentKey },
  );

function withOlderVersion(rows: Record<string, Row[]>, base: string | undefined): Record<string, Row[]> {
  if (base === undefined) return rows;
  return { ...rows, app_content_versions: [olderVersion(base), ...(rows['app_content_versions'] ?? [])] };
}

/** What the configuration names (Git Issue #105, finding (b)): the source's and the target's buckets. */
export const SOURCE_STORES: Stores = { uploads: { driver: 'gcs', name: 'cms-test-files' }, content: { driver: 'gcs', name: 'cms-test-content' } };
export const TARGET_STORES: Stores = { uploads: { driver: 'gcs', name: 'cms-prod-files' }, content: { driver: 'gcs', name: 'cms-prod-content' } };
/** The bucket flags that confirm TARGET_STORES. */
export const TARGET_BUCKETS = { uploads: 'cms-prod-files', content: 'cms-prod-content' };

export interface Environment {
  tables: ReturnType<typeof createMemoryCopyTables>;
  uploads: ObjectStore;
  content: ObjectStore;
  /** The stores as the configuration describes them. */
  stores: Stores;
}

/**
 * An older version of `ac-fr` under the same schema, resolved with `base` (Git Issue #105, review of #106): like the
 * API's, it has no reference rows, since only the newest version of a content and schema keeps them.
 */
export const olderVersion = (base: string): Row => ({
  id: 'acv-fr-0',
  content_id: 'ac-fr',
  app_id: 'app-1',
  data: { levels: [1], word: { type: 'word', id: 'w-fr' } },
  resolved: { levels: [1], word: { id: 'w-fr', text: 'ami', audioUrl: `${base}/api/words/w-fr/audio` } },
  seq: 0,
});

/** The source; `olderVersionBase` adds `olderVersion(olderVersionBase)`. */
export const sourceEnvironment = ({ olderVersionBase }: { olderVersionBase?: string } = {}): Environment => ({
  tables: createMemoryCopyTables(withOlderVersion(sourceRows(), olderVersionBase)),
  uploads: sourceUploads(),
  content: sourceContent(),
  stores: SOURCE_STORES,
});

export const emptyEnvironment = (): Environment => ({
  tables: createMemoryCopyTables(),
  uploads: createMemoryObjectStore(),
  content: createMemoryObjectStore({}, { assertKey: assertContentKey }),
  stores: TARGET_STORES,
});

/** A fresh temporary folder (`path.join(it, 'bundle')` does not exist yet) and its clean-up. */
export function temporaryFolder(): { dir: string; remove: () => void } {
  const dir = mkdtempSync(path.join(tmpdir(), 'content-copy-'));
  return {
    dir,
    remove: () => {
      rmSync(dir, { recursive: true, force: true });
    },
  };
}

/** Every key of a store (the memory store lists by prefix). */
export const allKeys = (store: ObjectStore): Promise<string[]> => store.list('');
