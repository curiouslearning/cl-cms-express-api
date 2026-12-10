import { createHash } from 'node:crypto';
import { z } from 'zod';
import type { UpsertAdapter } from './asset-types/upsert';
import type { PlannedWrite } from './asset-types/upsert';
import type { ReferenceResolver } from './library.references';
import { invalidField } from './library.tool-support';

/** The most items one call takes (FR-017). */
export const MAX_UPSERT_ITEMS = 500;

export interface UpsertConflict {
  /** The item as it was sent. */
  item: unknown;
  index: number;
  reason: string;
}

export interface UpsertChange {
  index: number;
  key: string;
  /** Only the fields (and references) that differ. */
  before: Record<string, unknown>;
  after: Record<string, unknown>;
}

/** The outcome of comparing a batch with the library: what a dry run reports and what the workflow applies. */
export interface UpsertPlan {
  language: string;
  type: string;
  created: { index: number; text: string }[];
  changed: UpsertChange[];
  unchanged: number;
  conflicts: UpsertConflict[];
  /** Identifies this plan against this library: any change to the batch or to a matched asset gives another. */
  planHash: string;
  /** Ids of every existing asset the batch matched (changed or not): the rows the workflow locks before it replans. */
  matchedIds: string[];
  /** For the workflow. */
  creates: PlannedWrite[];
  updates: (PlannedWrite & { id: string; key: string })[];
}

/** What the planner reads besides the adapter (wired in `libraryTools`). */
export interface PlannerDeps {
  resolver: ReferenceResolver;
  /** Registry key and content fingerprint of every live asset of the language, by id. */
  registry: (language: string) => Promise<Map<string, { key: string; contentFingerprint: string; audioFingerprint: string | null }>>;
  /** Sound ids of the language: a word segment must be one of them (a sound id passes through the resolver unchecked). */
  languageSoundIds: (language: string) => Promise<Set<string>>;
}

const sameJson = (a: unknown, b: unknown): boolean => JSON.stringify(a) === JSON.stringify(b);

/** Refuses a batch outside 1..500 items (VALIDATION). */
export function requireItemCount(count: number): void {
  if (count < 1) throw invalidField('items', 'Give at least one item');
  if (count > MAX_UPSERT_ITEMS) throw invalidField('items', `At most ${String(MAX_UPSERT_ITEMS)} items per call, got ${String(count)}; split the batch`);
}

/**
 * Compares a batch of one type with the language's library (reads only). Every item ends up created, changed,
 * unchanged or in conflict (invalid, duplicated in the batch, or naming something that does not resolve). The plan
 * carries the writes the workflow applies and a hash that identifies it.
 */
export async function planUpsert(
  deps: PlannerDeps,
  adapter: UpsertAdapter,
  language: string,
  type: string,
  rawItems: readonly unknown[],
): Promise<UpsertPlan> {
  requireItemCount(rawItems.length);
  const itemSchema = z.object(adapter.itemFields).strict();
  const conflicts = new Map<number, UpsertConflict>();
  const conflict = (index: number, reason: string): void => {
    if (!conflicts.has(index)) conflicts.set(index, { item: rawItems[index], index, reason });
  };

  // 1. Each item must be valid.
  const items = new Map<number, Record<string, unknown>>();
  rawItems.forEach((raw, index) => {
    const parsed = itemSchema.safeParse(raw);
    if (parsed.success) items.set(index, parsed.data);
    else conflict(index, parsed.error.issues.map(({ path, message }) => `${path.join('.') || 'item'}: ${message}`).join('; '));
  });

  // 2. No two items may share a natural key; both are reported.
  const byKey = new Map<string, number[]>();
  for (const [index, item] of items) {
    const key = item[adapter.keyField] as string;
    byKey.set(key, [...(byKey.get(key) ?? []), index]);
  }
  for (const [key, indexes] of byKey) {
    if (indexes.length > 1) for (const index of indexes) conflict(index, `Duplicate in the batch: "${key}" appears at items ${indexes.join(', ')}`);
  }

  // 2b. The type's own checks against the library (a UI text needs its English); conflicts like the others.
  if (adapter.check) {
    const valid = new Map([...items].filter(([index]) => !conflicts.has(index)));
    for (const [index, reason] of await adapter.check(language, valid)) conflict(index, reason);
  }

  // 3. References, resolved in one batch for the whole call.
  const resolved = new Map<number, string[]>();
  const refs = adapter.references;
  if (refs) {
    const pending: { index: number; position: number; value: unknown }[] = [];
    for (const [index, item] of items) {
      if (conflicts.has(index)) continue;
      const values = (item[refs.field] as unknown[] | undefined) ?? [];
      values.forEach((value, position) => pending.push({ index, position, value }));
      resolved.set(index, []);
    }
    const resolutions = await deps.resolver.resolveAll(language, pending.map(({ value }) => ({ slot: refs.slot, value })));
    const sounds = refs.slot === 'word.segment' ? await deps.languageSoundIds(language) : undefined;
    pending.forEach(({ index, position, value }, n) => {
      const resolution = resolutions[n];
      const where = `${refs.field}.${String(position)}`;
      if (!resolution || resolution.kind === 'unresolved') conflict(index, `${where}: ${resolution?.kind === 'unresolved' ? resolution.reason : `${JSON.stringify(value)} did not resolve`}`);
      else if (resolution.kind === 'ambiguous') conflict(index, `${where} matches several sounds (phonemes: ${resolution.candidates.join(', ')}); name one with { "grapheme": "...", "phoneme": "..." }`);
      else if (sounds && !sounds.has(resolution.id)) conflict(index, `${where}: "${resolution.id}" is not a sound of "${language}"`);
      else resolved.get(index)?.push(resolution.id);
    });
  }

  // 4. Compare with what exists.
  const existing = await adapter.existing(language);
  const registry = await deps.registry(language);
  const creates: PlannedWrite[] = [];
  const updates: UpsertPlan['updates'] = [];
  const created: UpsertPlan['created'] = [];
  const changed: UpsertChange[] = [];
  const fingerprints: unknown[] = [];
  const matchedIds: string[] = [];
  let unchanged = 0;

  for (const [index, item] of [...items].sort(([a], [b]) => a - b)) {
    if (conflicts.has(index)) continue;
    const key = item[adapter.keyField] as string;
    const ids = resolved.get(index) ?? [];
    const fields = adapter.fieldsOf(item);
    const current = existing.get(key);
    if (!current) {
      creates.push({ index, fields, references: ids });
      created.push({ index, text: key });
      continue;
    }
    matchedIds.push(current.id);
    const before: Record<string, unknown> = {};
    const after: Record<string, unknown> = {};
    const patch: Record<string, unknown> = {};
    for (const [name, value] of Object.entries(fields)) {
      if (item[name] === undefined || name === adapter.keyField) continue;
      const normalize = (v: unknown): unknown => adapter.normalizeField ? adapter.normalizeField(name, v) : v;
      if (!sameJson(normalize(current.fields[name]), normalize(value))) {
        before[name] = current.fields[name];
        after[name] = value;
        patch[name] = value;
      }
    }
    let references: readonly string[] = [];
    let referencesChanged = false;
    if (refs && item[refs.field] !== undefined) {
      if (refs.mode === 'replace') {
        if (!sameJson(current.references, ids)) {
          before[refs.field] = current.references;
          after[refs.field] = ids;
          references = ids;
          referencesChanged = true;
        }
      } else {
        const known = new Set(current.references);
        const added = [...new Set(ids)].filter((id) => !known.has(id));
        if (added.length > 0) {
          before[refs.field] = current.references;
          after[refs.field] = [...current.references, ...added];
          references = added;
        }
      }
    }
    const row = registry.get(current.id);
    fingerprints.push([index, current.id, row?.contentFingerprint ?? null, row?.audioFingerprint ?? null]);
    if (Object.keys(after).length === 0) {
      unchanged += 1;
      continue;
    }
    updates.push({ index, id: current.id, key: row?.key ?? '', fields: patch, references, ...(referencesChanged ? { referencesChanged } : {}) });
    changed.push({ index, key: row?.key ?? key, before, after });
  }

  const sortedConflicts = [...conflicts.values()].sort((a, b) => a.index - b.index);
  const planHash = createHash('sha256')
    .update(JSON.stringify({ language, type, creates, updates, unchanged, fingerprints, conflicts: sortedConflicts.map(({ index, reason }) => [index, reason]) }))
    .digest('hex');
  return { language, type, created, changed, unchanged, conflicts: sortedConflicts, planHash, matchedIds, creates, updates };
}
