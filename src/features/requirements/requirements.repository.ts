import type { Rule, SavedSource } from './requirements.types';

/** Whose list, as stored: `coreSlug` is '' for an engine's own list. */
export interface ScopeKey {
  engineSlug: string;
  coreSlug: string;
}

/** One saved version of a requirements list. */
export interface RequirementVersionRecord extends ScopeKey {
  id: string;
  /** 1, 2, … per scope. */
  revision: number;
  note: string;
  rules: Rule[];
  source: SavedSource;
  createdAt: Date;
  createdBy: string;
}

export type NewRequirementVersion = Omit<RequirementVersionRecord, 'revision'>;

/** One activation: from then on, `revision` is the scope's active version. */
export interface ActivationRecord extends ScopeKey {
  id: string;
  versionId: string;
  revision: number;
  previousRevision: number | null;
  activatedAt: Date;
  activatedBy: string;
}

/** Storage of saved requirement lists and their activations (POC, CLT-129). Rows are only ever added. */
export interface RequirementsRepository {
  /** The scope's versions, newest first. */
  listVersions: (scope: ScopeKey) => Promise<RequirementVersionRecord[]>;
  findVersion: (scope: ScopeKey, revision: number) => Promise<RequirementVersionRecord | undefined>;
  /**
   * Saves the scope's next revision (its highest plus 1, starting at 1). Throws ConflictError when another save took
   * the same revision at the same moment.
   */
  insertNext: (row: NewRequirementVersion) => Promise<RequirementVersionRecord>;
  /** The scope's activations, newest first; the first is the active version. */
  listActivations: (scope: ScopeKey) => Promise<ActivationRecord[]>;
  insertActivation: (row: ActivationRecord) => Promise<ActivationRecord>;
}
