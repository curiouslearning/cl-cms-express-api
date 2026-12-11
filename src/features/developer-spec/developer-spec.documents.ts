import { existsSync, readFileSync, statSync } from 'node:fs';
import path from 'node:path';
import { NotFoundError } from '@/shared/http/errors';
import type { DeveloperSpec, DeveloperSpecDocument } from './developer-spec.types';
import { frontMatterSchema } from './developer-spec.validation';

/** Where the documents live, relative to the working directory (`/app` in the image, the repository root locally). */
export const DEVELOPER_SPEC_DIR = 'docs/game-developer-spec';

/** The public path the documents are served under (the REST mount and every URL handed out). */
export const DEVELOPER_SPEC_PATH = '/api/public/developer-spec';

/**
 * The served documents, by id. A request never names a file: adding a document is one entry here and one file. The
 * first entry is the default document (the main spec).
 */
export const DEVELOPER_SPEC_CATALOGUE: readonly { id: string; file: string }[] = [
  { id: 'game-developer-spec', file: 'game-developer-spec.md' },
  { id: 'asset-requirements', file: 'asset-requirements.md' },
  // Issue #87: how the parent app reads the published (Manifest v2) files, with tested samples.
  { id: 'parent-app-contract', file: 'parent-app-contract.md' },
];

/** A document that cannot be served: start-up stops with this, naming the file. */
export class DeveloperSpecLoadError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'DeveloperSpecLoadError';
  }
}

const FRONT_MATTER = /^---\r?\n([\s\S]*?)\r?\n---(?:\r?\n|$)/;
const LINE = /^([a-z]+):[ \t]*(.*?)[ \t]*$/;

/** The four `key: value` lines at the top of a document, checked against the front matter schema. */
export function parseFrontMatter(markdown: string, file: string): ReturnType<typeof frontMatterSchema.parse> {
  const block = FRONT_MATTER.exec(markdown);
  if (!block) throw new DeveloperSpecLoadError(`${file}: the document must start with a front matter block (--- id, title, version, updated ---)`);
  const fields: Record<string, string> = {};
  for (const line of (block[1] ?? '').split(/\r?\n/)) {
    if (line.trim() === '') continue;
    const match = LINE.exec(line);
    if (!match) throw new DeveloperSpecLoadError(`${file}: front matter line "${line}" is not "key: value"`);
    const [, key = '', value = ''] = match;
    if (key in fields) throw new DeveloperSpecLoadError(`${file}: front matter key "${key}" appears twice`);
    fields[key] = value;
  }
  const parsed = frontMatterSchema.safeParse(fields);
  if (!parsed.success) {
    const problems = parsed.error.issues.map(({ path: at, message }) => (at.length > 0 ? `${at.join('.')}: ${message}` : message));
    throw new DeveloperSpecLoadError(`${file}: front matter is invalid (${problems.join('; ')})`);
  }
  return parsed.data;
}

const VERSION_LINE = /\*\*Version (\S+) · (\S+)\*\*/;

/**
 * The body repeats the version: its `**Version X · date**` line and its changelog's entry `- **X — date**`. A bump of
 * the front matter that misses either would serve a document that contradicts itself (review T011), so it stops
 * start-up like a bad header.
 */
function checkVersionCopies(markdown: string, { version, updated }: { version: string; updated: string }, file: string): void {
  const line = VERSION_LINE.exec(markdown);
  if (line && (line[1] !== version || line[2] !== updated)) {
    throw new DeveloperSpecLoadError(`${file}: the body says "Version ${line[1] ?? ''} · ${line[2] ?? ''}", the front matter ${version} · ${updated}`);
  }
  const entry = `- **${version} — ${updated}**`;
  if (!markdown.includes(entry)) throw new DeveloperSpecLoadError(`${file}: no changelog entry "${entry}" for the front matter's version`);
}

/**
 * Reads every catalogue document from `dir` once. Throws `DeveloperSpecLoadError` naming the folder or file when one
 * is missing or its front matter is wrong, so a broken document stops start-up instead of shipping (FR-011).
 */
export function loadDeveloperSpec(
  dir: string = DEVELOPER_SPEC_DIR,
  catalogue: readonly { id: string; file: string }[] = DEVELOPER_SPEC_CATALOGUE,
): DeveloperSpec {
  const folder = path.resolve(dir);
  if (!existsSync(folder) || !statSync(folder).isDirectory()) {
    throw new DeveloperSpecLoadError(`The game developer spec folder ${dir} is missing`);
  }
  const documents: DeveloperSpecDocument[] = catalogue.map(({ id, file }) => {
    const shown = path.join(dir, file);
    const full = path.join(folder, file);
    if (!existsSync(full)) throw new DeveloperSpecLoadError(`${shown}: the document is missing`);
    const markdown = readFileSync(full, 'utf8');
    const header = parseFrontMatter(markdown, shown);
    if (header.id !== id) throw new DeveloperSpecLoadError(`${shown}: front matter id "${header.id}" should be "${id}"`);
    checkVersionCopies(markdown, header, shown);
    return { ...header, markdown, bytes: Buffer.byteLength(markdown, 'utf8') };
  });
  const [main] = documents;
  if (!main) throw new DeveloperSpecLoadError('The game developer spec catalogue is empty');
  const byId = new Map(documents.map((document) => [document.id, document]));
  return {
    documents,
    main,
    find: (id) => byId.get(id),
    summaries: (publicBase) =>
      documents.map(({ id, title, version, updated, bytes }) => ({ id, title, version, updated, bytes, url: `${publicBase}${DEVELOPER_SPEC_PATH}/${id}` })),
  };
}

/** The message of an unknown id, listing the ids that exist (REST and the MCP tool say the same). */
export const unknownDocument = (spec: DeveloperSpec, id: string): NotFoundError =>
  new NotFoundError(`No developer spec document "${id}". The documents are: ${spec.documents.map((document) => document.id).join(', ')}.`);
