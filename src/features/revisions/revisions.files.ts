import type { RevisionFile } from './revisions.types';

const LANGUAGE_FILE = /^static\/v2\/languages\/[^/]+\.json$/;

const isObject = (value: unknown): value is Record<string, unknown> => typeof value === 'object' && value !== null;

const listOf = (value: unknown): unknown[] => (Array.isArray(value) ? (value as unknown[]) : []);

/** The pack ids the recorded language files list. `index.json` lists no packs and is skipped. */
export const packIdsOf = (files: readonly RevisionFile[] | null): Set<string> => {
  const ids = new Set<string>();
  for (const file of files ?? []) {
    if (!LANGUAGE_FILE.test(file.path) || !isObject(file.json)) continue;
    for (const app of listOf(file.json['apps'])) {
      if (!isObject(app)) continue;
      for (const pack of listOf(app['packs'])) if (isObject(pack) && typeof pack['id'] === 'string') ids.add(pack['id']);
    }
  }
  return ids;
};
