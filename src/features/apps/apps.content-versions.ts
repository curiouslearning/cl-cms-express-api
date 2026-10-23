// Content versions (spec 017, contract §1.1, §6.6, §8.3, research R19–R21): which version is live, which is served,
// where the mirror comes from, and what the public content endpoint answers. Pure functions over version rows.

/** What these rules need of a content version. */
export interface VersionRow {
  id: string;
  schemaId: string;
}

/**
 * A content's live versions (the newest per schema version), from its versions listed newest first; the result is
 * newest first too.
 */
export function liveVersionsOf<T extends VersionRow>(newestFirst: readonly T[]): T[] {
  const seen = new Set<string>();
  return newestFirst.filter((v) => {
    if (seen.has(v.schemaId)) return false;
    seen.add(v.schemaId);
    return true;
  });
}

/** The served version: the live one for the active schema version (none when nothing is active or it has none). */
export const servedVersionOf = <T extends VersionRow>(live: readonly T[], activeSchemaId: string | null): T | undefined =>
  activeSchemaId === null ? undefined : live.find((v) => v.schemaId === activeSchemaId);

/** The mirror's source (FR-017): the served version, else the newest live one; none for an unversioned content. */
export const mirrorSourceOf = <T extends VersionRow>(live: readonly T[], activeSchemaId: string | null): T | undefined =>
  servedVersionOf(live, activeSchemaId) ?? live[0];

/**
 * What the public endpoint serves (contract §6.6), also shown as `publicStatus`: `served` = 200 from the served
 * version (its snapshot, or its data when it has no references); `legacy` = 200, the stored document of an
 * unversioned content; `not-resolved` = 409 `CONTENT_NOT_RESOLVED`; `missing-version` = 409 `CONTENT_VERSION_MISSING`.
 */
export type PublicStatus = 'served' | 'legacy' | 'not-resolved' | 'missing-version';

export interface PublicState {
  /** The content has at least one content version. */
  versioned: boolean;
  /** Its served version, if any: whether it holds references and whether it has a snapshot. */
  served?: { hasReferences: boolean; resolved: boolean } | undefined;
  /** Unversioned only: whether the stored document holds a value at a reference node of the active version. */
  storedHoldsReferences: boolean;
}

export function publicStatusOf({ versioned, served, storedHoldsReferences }: PublicState): PublicStatus {
  if (served !== undefined) return served.resolved || !served.hasReferences ? 'served' : 'not-resolved';
  if (versioned) return 'missing-version';
  return storedHoldsReferences ? 'not-resolved' : 'legacy';
}

/** The body of a 200 from a served version: its snapshot when it has one, else its authoring document. */
export const servedDocumentOf = (version: { data: Record<string, unknown>; resolved: Record<string, unknown> | null }): Record<string, unknown> =>
  version.resolved ?? version.data;
