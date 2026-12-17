// References in content documents (spec 017, contract §2.8, §6, research R11, R12): collect them by walking a
// definition and a document together, project them through the phonics port, build the resolved document, and
// fingerprint each projection.
import { createHash } from 'node:crypto';
import { childPointer, REFERENCE_KINDS, type Definition, type DefinitionNode, type ReferenceKind } from './apps.definition';
import { canonicalJson } from './apps.versioning';

/** A reference in an authoring document: where it is and what it names. */
export interface FoundReference {
  /** JSON Pointer into the authoring document (`/Levels/0/Puzzles/2/targetstones/0/StoneText`). */
  path: string;
  type: ReferenceKind;
  id: string;
}

/** What the reference port answers for one reference (structurally phonics' and the library's `Projected`). */
export type ProjectedReference = { projection: unknown } | { problem: 'not-found' | 'wrong-language' };

/**
 * The reference port (wired in src/app.ts: phonics for graphemes, words and sounds, the library for syllables and
 * sentences): the public projections of references in one language, keyed by `referenceKeyOf`. URLs are absolute with `base`; an empty base gives origin-relative URLs.
 */
export type ProjectReferences = (
  languageCode: string,
  refs: readonly { type: ReferenceKind; id: string }[],
  base: string,
) => Promise<Map<string, ProjectedReference>>;

/** The key of a reference in a projection map (the same as phonics' `referenceKey`). */
export const referenceKeyOf = ({ type, id }: { type: string; id: string }): string => `${type}:${id}`;

/** One problem with a reference, as a `CONTENT_INVALID` issue (contract §6.5 step 2). */
export interface ReferenceIssue {
  path: string;
  message: string;
  code: 'REFERENCE_NOT_FOUND' | 'REFERENCE_WRONG_LANGUAGE';
}

/** A reference row of a content version (the repository adds the version, content and schema version). */
export interface ResolvedReferenceRow {
  path: string;
  refType: ReferenceKind;
  targetId: string;
  fingerprint: string;
}

/** The outcome of resolving a document's references. */
export type Resolution =
  | {
      ok: true;
      hasReferences: boolean;
      /** The resolved document; null when the document has no references. */
      resolved: Record<string, unknown> | null;
      references: ResolvedReferenceRow[];
    }
  | { ok: false; issues: ReferenceIssue[] };

const isObject = (value: unknown): value is Record<string, unknown> =>
  typeof value === 'object' && value !== null && !Array.isArray(value);

const KINDS: readonly string[] = REFERENCE_KINDS;

/** Follows `ref` nodes to the node they use (a checked definition has no cycle; the bound guards a broken one). */
function expand(definition: Definition, node: DefinitionNode): DefinitionNode | undefined {
  let current: DefinitionNode | undefined = node;
  for (let hops = 0; current?.type === 'ref'; hops += 1) {
    if (hops > Object.keys(definition.definitions).length) return undefined;
    current = definition.definitions[current.definition];
  }
  return current;
}

/**
 * Every value at a `reference` node of the definition, in document order (fields in definition order, map keys and
 * array items in document order). `strict` keeps only well-formed references (`{ type, id }` with a known kind and a
 * string id); otherwise any value there counts (the unversioned-document check of contract §6.6).
 */
function walk(definition: Definition, document: unknown, strict: boolean): { path: string; value: unknown }[] {
  const out: { path: string; value: unknown }[] = [];
  const visit = (start: DefinitionNode, value: unknown, path: string): void => {
    const node = expand(definition, start);
    if (node === undefined || value === undefined) return;
    switch (node.type) {
      case 'reference':
        out.push({ path, value });
        return;
      case 'object':
        if (!isObject(value)) return;
        for (const field of node.fields) {
          if (Object.hasOwn(value, field.key)) visit(field.node, value[field.key], childPointer(path, field.key));
        }
        return;
      case 'map':
        if (!isObject(value)) return;
        for (const [key, item] of Object.entries(value)) {
          visit(node.fields.find((f) => f.key === key)?.node ?? node.values, item, childPointer(path, key));
        }
        return;
      case 'array':
        if (!Array.isArray(value)) return;
        value.forEach((item: unknown, index) => {
          visit(node.items, item, childPointer(path, index));
        });
        return;
      default:
        // Primitives, enums, unions and raw fragments hold no reference (contract §2.8, §2.11).
        return;
    }
  };
  visit(definition.root, document, '');
  return strict
    ? out.filter(({ value }) => isObject(value) && typeof value['type'] === 'string' && KINDS.includes(value['type']) && typeof value['id'] === 'string')
    : out;
}

/** The references of a document valid against the definition's authoring schema (research R11 step 1). */
export function collectReferences(definition: Definition, document: unknown): FoundReference[] {
  return walk(definition, document, true).map(({ path, value }) => {
    const ref = value as { type: ReferenceKind; id: string };
    return { path, type: ref.type, id: ref.id };
  });
}

/** Whether a document holds any value at a reference node (contract §6.6: an unversioned document with references). */
export const holdsReferences = (definition: Definition, document: unknown): boolean => walk(definition, document, false).length > 0;

/** SHA-256 (hex) of the canonical JSON of a projection built with an empty base (research R12). */
export const fingerprintOf = (projection: unknown): string => createHash('sha256').update(canonicalJson(projection)).digest('hex');

/** A projection built with an empty base, with `base` put in front of every origin-relative URL (`…Url` keys). */
export function withBase(projection: unknown, base: string): unknown {
  if (Array.isArray(projection)) return projection.map((item) => withBase(item, base));
  if (!isObject(projection)) return projection;
  return Object.fromEntries(
    Object.entries(projection).map(([key, value]) => [
      key,
      key.endsWith('Url') && typeof value === 'string' && value.startsWith('/') ? `${base}${value}` : withBase(value, base),
    ]),
  );
}

const unescape = (segment: string): string => segment.replaceAll('~1', '/').replaceAll('~0', '~');

/** A deep copy of the document with the value at each JSON Pointer replaced (research R11 step 4). */
export function replaceAt(document: Record<string, unknown>, replacements: readonly { path: string; value: unknown }[]): Record<string, unknown> {
  const copy = structuredClone(document);
  for (const { path, value } of replacements) {
    const segments = path.split('/').slice(1).map(unescape);
    const last = segments.pop();
    if (last === undefined) continue;
    let parent: unknown = copy;
    for (const segment of segments) parent = Array.isArray(parent) ? parent[Number(segment)] : isObject(parent) ? parent[segment] : undefined;
    if (Array.isArray(parent)) parent[Number(last)] = structuredClone(value);
    else if (isObject(parent)) parent[last] = structuredClone(value);
  }
  return copy;
}

const issueMessage = (ref: FoundReference, problem: 'not-found' | 'wrong-language', languageCode: string): string =>
  problem === 'not-found'
    ? `There is no ${ref.type} ${ref.id}`
    : `The ${ref.type} ${ref.id} does not belong to the language "${languageCode}"`;

/**
 * Checks and resolves a document's references in a language (contract §6.5 steps 2–3): each must exist and belong to
 * the language; the resolved document replaces exactly the references with their projections (URLs with `base`), and
 * each reference row carries the fingerprint of its projection.
 */
export async function resolveReferences(
  definition: Definition,
  document: Record<string, unknown>,
  languageCode: string,
  base: string,
  project: ProjectReferences,
): Promise<Resolution> {
  const refs = collectReferences(definition, document);
  if (refs.length === 0) return { ok: true, hasReferences: false, resolved: null, references: [] };
  const unique = [...new Map(refs.map((r) => [referenceKeyOf(r), { type: r.type, id: r.id }])).values()];
  const projected = await project(languageCode, unique, '');
  const issues: ReferenceIssue[] = [];
  const rows: ResolvedReferenceRow[] = [];
  const replacements: { path: string; value: unknown }[] = [];
  for (const ref of refs) {
    const answer = projected.get(referenceKeyOf(ref)) ?? { problem: 'not-found' as const };
    if ('problem' in answer) {
      issues.push({
        path: ref.path,
        message: issueMessage(ref, answer.problem, languageCode),
        code: answer.problem === 'not-found' ? 'REFERENCE_NOT_FOUND' : 'REFERENCE_WRONG_LANGUAGE',
      });
      continue;
    }
    rows.push({ path: ref.path, refType: ref.type, targetId: ref.id, fingerprint: fingerprintOf(answer.projection) });
    replacements.push({ path: ref.path, value: withBase(answer.projection, base) });
  }
  if (issues.length > 0) return { ok: false, issues };
  return { ok: true, hasReferences: true, resolved: replaceAt(document, replacements), references: rows };
}

/**
 * Resolves an adopted document (contract §8.3.4): it is not re-validated, and its references are recorded whatever
 * they resolve to (a target that is missing or of another language gets an empty fingerprint, so it shows as
 * outdated). The snapshot is built only when every reference resolves and a public base is known (`PUBLIC_API_BASE`
 * at start-up); otherwise it is null and the public endpoint answers 409 `CONTENT_NOT_RESOLVED` (contract §6.6).
 */
export async function resolveForAdoption(
  definition: Definition,
  document: Record<string, unknown>,
  languageCode: string,
  base: string | undefined,
  project: ProjectReferences,
): Promise<Extract<Resolution, { ok: true }>> {
  const refs = collectReferences(definition, document);
  if (refs.length === 0) return { ok: true, hasReferences: false, resolved: null, references: [] };
  const unique = [...new Map(refs.map((r) => [referenceKeyOf(r), { type: r.type, id: r.id }])).values()];
  const projected = await project(languageCode, unique, '');
  const replacements: { path: string; value: unknown }[] = [];
  const references: ResolvedReferenceRow[] = [];
  for (const ref of refs) {
    const answer = projected.get(referenceKeyOf(ref));
    if (answer === undefined || 'problem' in answer) {
      references.push({ path: ref.path, refType: ref.type, targetId: ref.id, fingerprint: '' });
      continue;
    }
    if (base !== undefined) replacements.push({ path: ref.path, value: withBase(answer.projection, base) });
    references.push({ path: ref.path, refType: ref.type, targetId: ref.id, fingerprint: fingerprintOf(answer.projection) });
  }
  const complete = replacements.length === refs.length;
  const resolved = complete && base !== undefined ? replaceAt(document, replacements) : null;
  return { ok: true, hasReferences: true, resolved, references };
}

/** Why a reference of a live content version no longer matches its snapshot (contract §9). */
export type OutdatedReason = 'changed' | 'missing' | 'wrong-language' | 'snapshot-stale';

/** A recorded reference row, as the staleness check needs it. */
export interface RecordedReference {
  path: string;
  refType: string;
  targetId: string;
  fingerprint: string;
}

/**
 * The outdated references of one live content version (contract §9, research R12), by path: a target that is gone
 * (`missing`) or of another language than the content (`wrong-language`); else, every reference of a version whose
 * snapshot is stale as a whole (`snapshotStale`: references without a snapshot, or the served version of a content
 * with a pending previous-release edit) is `snapshot-stale`; else a projection whose fingerprint differs from the
 * recorded one is `changed`. `projected` holds the current projections in the content's language (empty base, so a
 * change of the public base flags nothing).
 */
export function outdatedReferencesOf(
  rows: readonly RecordedReference[],
  projected: ReadonlyMap<string, ProjectedReference>,
  snapshotStale: boolean,
): { path: string; type: ReferenceKind; id: string; reason: OutdatedReason }[] {
  const out: { path: string; type: ReferenceKind; id: string; reason: OutdatedReason }[] = [];
  for (const row of rows) {
    if (!KINDS.includes(row.refType)) continue;
    const answer = projected.get(referenceKeyOf({ type: row.refType, id: row.targetId }));
    let reason: OutdatedReason | undefined;
    if (answer === undefined || 'problem' in answer) reason = answer?.problem === 'wrong-language' ? 'wrong-language' : 'missing';
    else if (snapshotStale) reason = 'snapshot-stale';
    else if (fingerprintOf(answer.projection) !== row.fingerprint) reason = 'changed';
    if (reason !== undefined) out.push({ path: row.path, type: row.refType as ReferenceKind, id: row.targetId, reason });
  }
  return out;
}
