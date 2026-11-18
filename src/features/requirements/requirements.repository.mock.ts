import type {
  ActivationRecord,
  RequirementsRepository,
  RequirementVersionRecord,
  ScopeKey,
} from './requirements.repository';

const inScope = (scope: ScopeKey) => (row: ScopeKey) =>
  row.engineSlug === scope.engineSlug && row.coreSlug === scope.coreSlug;

/** In-memory RequirementsRepository; starts empty. */
export function createMockRequirementsRepository(): RequirementsRepository {
  const versions: RequirementVersionRecord[] = [];
  // Insertion order is activation order.
  const activations: ActivationRecord[] = [];

  const versionsOf = (scope: ScopeKey) =>
    versions.filter(inScope(scope)).sort((a, b) => b.revision - a.revision);

  return {
    listVersions: (scope) => Promise.resolve(structuredClone(versionsOf(scope))),

    findVersion: (scope, revision) => {
      const row = versions.find((version) => inScope(scope)(version) && version.revision === revision);
      return Promise.resolve(row && structuredClone(row));
    },

    insertNext: (row) => {
      const saved: RequirementVersionRecord = {
        ...structuredClone(row),
        revision: (versionsOf(row)[0]?.revision ?? 0) + 1,
      };
      versions.push(saved);
      return Promise.resolve(structuredClone(saved));
    },

    listActivations: (scope) => Promise.resolve(structuredClone(activations.filter(inScope(scope)).reverse())),

    insertActivation: (row) => {
      activations.push(structuredClone(row));
      return Promise.resolve(structuredClone(row));
    },
  };
}
