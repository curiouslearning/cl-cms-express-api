import type { AssetRegistryWriter, AssetType } from '@/shared/data/asset-registry';
import { BatchError, type UnitHandle, type UnitOfWork } from '@/shared/data/unit-of-work';
import { ConflictError } from '@/shared/http/errors';
import type { UpsertAdapter, UpsertRegistryFacts } from './asset-types/upsert';
import type { UpsertPlan } from './library.upsert';
import type { ReferenceResolver } from './library.references';

/** The named steps of the apply, in the order they run (documented in docs/mcp-tools.md and checked by a scenario). */
export const UPSERT_STEPS = ['resolveReferences', 'writeAssets', 'writeSoundsAndSegments', 'writeRegistryEntries', 'collectTouched'] as const;
export type UpsertStep = (typeof UPSERT_STEPS)[number];

export interface UpsertWorkflowDeps {
  /** The transaction the workflow owns: every write of the steps commits or rolls back together. */
  unitOfWork: UnitOfWork;
  /** The registry writer (the library's own table): only `writeRegistryEntries` calls it. */
  registry: AssetRegistryWriter<UnitHandle>;
  resolver: ReferenceResolver;
  now?: () => Date;
}

/** What `apply` reports: the ids of the assets it created and changed, in plan order. */
export interface UpsertOutcome {
  createdIds: string[];
  changedIds: string[];
}

const refused = (reason: string): ConflictError =>
  new ConflictError(`${reason}. The library changed since the plan was made: run library_upsert_assets again with dryRun true and review the new plan`);

/**
 * The apply of `library_upsert_assets`, written out as one workflow so reading this class is reading the whole
 * operation (spec 021, research R18). It owns one transaction (`UnitOfWork`) and runs five named steps in order:
 *
 *   1. `resolveReferences`        reads: references of the plan are resolved again, in one batch, in the unit
 *   2. `writeAssets`              writes the asset rows of the call's one type: that type's own table only
 *   3. `writeSoundsAndSegments`   writes grapheme sounds or word segments: the sound and segment tables only
 *   4. `writeRegistryEntries`     registers each created asset and touches each changed one: the registry table only
 *   5. `collectTouched`           reads nothing, writes nothing: the ids for the write log
 *
 * No repository writes a registry entry or another model as a side effect (there are no triggers): every table is
 * written by the step that names it. A failure in any step rejects the unit and undoes every write of steps 2 to 4.
 * Inputs and outputs are plain data so the workflow can later run as a job or from a queue. It never deletes.
 */
export class UpsertAssetsWorkflow {
  constructor(private readonly deps: UpsertWorkflowDeps) {}

  /** Applies a plan that has no conflicts. A write that no longer holds (the library moved on) is a CONFLICT, nothing written. */
  async apply(adapter: UpsertAdapter, type: string, plan: UpsertPlan): Promise<UpsertOutcome> {
    try {
      return await this.deps.unitOfWork.run(
        async (unit) => {
          await this.resolveReferences(adapter, plan);
          const createdIds = await this.writeAssets(unit, adapter, plan);
          await this.writeSoundsAndSegments(unit, adapter, plan, createdIds);
          await this.writeRegistryEntries(unit, adapter, type as AssetType, plan, createdIds);
          return this.collectTouched(plan, createdIds);
        },
        { language: plan.language },
      );
    } catch (error: unknown) {
      if (error instanceof BatchError) {
        throw refused(`Item ${String(error.index)} of a write batch could not be written (${error.reason})`);
      }
      throw error;
    }
  }

  /**
   * Step 1. Reads only. The references of the plan (word segments, grapheme sounds) must still resolve to the ids the
   * plan holds; one batched lookup per reference kind, never one query per reference.
   */
  private async resolveReferences(adapter: UpsertAdapter, plan: UpsertPlan): Promise<void> {
    const refs = adapter.references;
    if (!refs) return;
    const planned = [...plan.creates, ...plan.updates].filter((write) => write.references.length > 0);
    if (planned.length === 0) return;
    // The plan holds ids; each must still be what the resolver finds for it ("sound id" and "phoneme id" forms).
    const resolutions = await this.deps.resolver.resolveAll(
      plan.language,
      planned.flatMap((write) => write.references.map((value) => ({ slot: refs.slot, value }))),
    );
    const stale = resolutions.findIndex((resolution) => resolution.kind !== 'resolved');
    if (stale >= 0) throw refused('A referenced asset no longer exists');
  }

  /** Step 2. Writes the asset rows (graphemes, phonemes, words, syllables or sentences: the call's one type). Returns the created ids in plan order. */
  private writeAssets(unit: UnitHandle, adapter: UpsertAdapter, plan: UpsertPlan): Promise<string[]> {
    return adapter.writeAssets(unit, plan.language, plan.creates, plan.updates);
  }

  /** Step 3. Writes the dependent rows: grapheme sounds (graphemes) or word segments (words). Skipped for the other types. */
  private async writeSoundsAndSegments(unit: UnitHandle, adapter: UpsertAdapter, plan: UpsertPlan, createdIds: readonly string[]): Promise<void> {
    if (!adapter.writeDependents) return;
    await adapter.writeDependents(
      unit,
      plan.creates.map((write, n) => ({ ...write, id: createdIds[n] as string })),
      plan.updates,
    );
  }

  /** Step 4. Registers each created asset and touches each changed one from the rows as the unit now holds them: the registry table only. */
  private async writeRegistryEntries(unit: UnitHandle, adapter: UpsertAdapter, type: AssetType, plan: UpsertPlan, createdIds: readonly string[]): Promise<void> {
    const at = (this.deps.now ?? (() => new Date()))();
    const facts = new Map<string, UpsertRegistryFacts>((await adapter.registryFacts(unit, [...createdIds, ...plan.updates.map((u) => u.id)])).map((f) => [f.id, f]));
    const factsOf = (id: string): UpsertRegistryFacts => {
      const found = facts.get(id);
      if (!found) throw new Error(`No registry facts for asset ${id}`);
      return found;
    };
    for (const id of createdIds) {
      const { languageCode, text, contentFingerprint, audioFingerprint } = factsOf(id);
      await this.deps.registry.register(unit, { id, languageCode, type, text, contentFingerprint, audioFingerprint, at });
    }
    for (const { id } of plan.updates) {
      const { text, contentFingerprint, audioFingerprint } = factsOf(id);
      await this.deps.registry.touch(unit, id, { text, contentFingerprint, audioFingerprint, at });
    }
  }

  /** Step 5. The ids of every asset the call created or changed, for the write log. Writes nothing. */
  private collectTouched(plan: UpsertPlan, createdIds: readonly string[]): UpsertOutcome {
    return { createdIds: [...createdIds], changedIds: plan.updates.map((update) => update.id) };
  }
}
