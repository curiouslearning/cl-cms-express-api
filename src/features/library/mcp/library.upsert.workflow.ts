import type { AssetRegistryWriter, AssetType } from '@/shared/data/asset-registry';
import { BatchError, UnitBusyError, type UnitHandle, type UnitOfWork } from '@/shared/data/unit-of-work';
import { AppError, ConflictError } from '@/shared/http/errors';
import type { UpsertAdapter, UpsertRegistryFacts } from './asset-types/upsert';
import { planUpsert, type PlannerDeps, type UpsertPlan } from './library.upsert';
import type { ReferenceResolver } from './library.references';
import type { ApplyGate } from './library.upsert.gate';

/** The named steps of the apply, in the order they run (documented in docs/mcp-tools.md and checked by a scenario). */
export const UPSERT_STEPS = ['lockAndReplan', 'resolveReferences', 'writeAssets', 'writeSoundsAndSegments', 'writeRegistryEntries', 'collectTouched'] as const;
export type UpsertStep = (typeof UPSERT_STEPS)[number];

export interface UpsertWorkflowDeps {
  /** The transaction the workflow owns: every write of the steps commits or rolls back together. */
  unitOfWork: UnitOfWork;
  /** The registry writer (the library's own table): only `writeRegistryEntries` calls it. */
  registry: AssetRegistryWriter<UnitHandle>;
  resolver: ReferenceResolver;
  /** Only `size` applies run at once in this process; the others wait before any transaction opens (research R19). */
  gate: ApplyGate;
  /** What the planner reads (the same reads as the dry run): `lockAndReplan` plans again with them once the rows are locked. */
  planner: PlannerDeps;
  now?: () => Date;
}

/** The call to apply: the batch as sent, and the planHash of the dry run the client reviewed. */
export interface UpsertRequest {
  language: string;
  type: string;
  items: readonly unknown[];
  expectedPlanHash: string;
}

/** What `apply` reports: the ids of the assets it created and changed, in plan order. */
export interface UpsertOutcome {
  /** The plan that was applied: the one computed under the locks, which is what the dry run showed. */
  plan: UpsertPlan;
  createdIds: string[];
  changedIds: string[];
}

const refused = (reason: string): ConflictError =>
  new ConflictError(`${reason}. The library changed since the plan was made: run library_upsert_assets again with dryRun true and review the new plan`);

/**
 * The apply of `library_upsert_assets`, written out as one workflow so reading this class is reading the whole
 * operation (spec 021, research R18 and R19). It owns one transaction (`UnitOfWork`, serialised per language) and runs
 * six named steps in order:
 *
 *   1. `lockAndReplan`            locks the matched asset rows FOR UPDATE, plans again on that locked state and refuses
 *                                 (CONFLICT, nothing written) unless it is the plan the client reviewed
 *   2. `resolveReferences`        reads: references of the plan are resolved again, in one batch, in the unit
 *   3. `writeAssets`              writes the asset rows of the call's one type: that type's own table only
 *   4. `writeSoundsAndSegments`   writes grapheme sounds or word segments: the sound and segment tables only
 *   5. `writeRegistryEntries`     registers each created asset and touches each changed one: the registry table only
 *   6. `collectTouched`           reads nothing, writes nothing: the ids for the write log
 *
 * Steps 2 to 6 write from the plan of step 1, never from one made before the transaction. No repository writes a
 * registry entry or another model as a side effect (there are no triggers): every table is written by the step that
 * names it. A failure in any step rejects the unit and undoes every write of steps 3 to 5.
 * Inputs and outputs are plain data so the workflow can later run as a job or from a queue. It never deletes.
 */
export class UpsertAssetsWorkflow {
  constructor(private readonly deps: UpsertWorkflowDeps) {}

  /**
   * Applies the batch if it still gives the reviewed plan and the plan has no conflicts. A library that changed since the
   * dry run, a plan with conflicts, or a write that no longer holds is a CONFLICT, nothing written.
   */
  async apply(adapter: UpsertAdapter, request: UpsertRequest): Promise<UpsertOutcome> {
    const { language, type } = request;
    try {
      // The wait for a turn holds no connection and no lock: the gate is outside the transaction.
      return await this.deps.gate.run(() => this.deps.unitOfWork.run(
        async (unit) => {
          const plan = await this.lockAndReplan(unit, adapter, request);
          await this.resolveReferences(adapter, plan);
          const createdIds = await this.writeAssets(unit, adapter, plan);
          await this.writeSoundsAndSegments(unit, adapter, plan, createdIds);
          await this.writeRegistryEntries(unit, adapter, type as AssetType, plan, createdIds);
          return this.collectTouched(plan, createdIds);
        },
        // One import per language at a time, across instances too: another one running refuses at once (`try`), nothing queues in a transaction.
        { language, lock: 'try' },
      ));
    } catch (error: unknown) {
      if (error instanceof UnitBusyError) throw new ConflictError(`An import for ${language} is already running; try again shortly`);
      if (error instanceof BatchError) {
        throw refused(`Item ${String(error.index)} of a write batch could not be written (${error.reason})`);
      }
      throw error;
    }
  }

  /**
   * Step 1. Plans the batch, locks every existing asset it matched `FOR UPDATE` (a REST edit of one waits until this
   * unit ends), then plans again: the rows are now frozen, so the second plan is the state the writes build on. Its
   * hash must be the reviewed one, else the library changed since the dry run (CONFLICT, nothing written). The first
   * plan only finds which rows to lock; a row that appeared, vanished or changed in between shows up as another hash.
   */
  private async lockAndReplan(unit: UnitHandle, adapter: UpsertAdapter, request: UpsertRequest): Promise<UpsertPlan> {
    const { language, type, items, expectedPlanHash } = request;
    const unlocked = await planUpsert(this.deps.planner, adapter, language, type, items);
    await adapter.lockExisting(unit, unlocked.matchedIds);
    const plan = await planUpsert(this.deps.planner, adapter, language, type, items);
    if (plan.planHash !== expectedPlanHash) {
      throw new ConflictError('The library changed since the dry run; run the dry run again (library_upsert_assets with dryRun true) and review the new plan');
    }
    if (plan.conflicts.length > 0) {
      const count = String(plan.conflicts.length);
      throw new AppError(409, 'CONFLICT', `The plan has ${count} conflict${plan.conflicts.length === 1 ? '' : 's'} and nothing was written; fix the items listed in the details and dry-run again`, { conflicts: plan.conflicts });
    }
    return plan;
  }

  /**
   * Step 2. Reads only. The references of the plan (word segments, grapheme sounds) must still resolve to the ids the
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

  /** Step 3. Writes the asset rows (graphemes, phonemes, words, syllables, sentences or UI text: the call's one type). Returns the created ids in plan order. */
  private writeAssets(unit: UnitHandle, adapter: UpsertAdapter, plan: UpsertPlan): Promise<string[]> {
    return adapter.writeAssets(unit, plan.language, plan.creates, plan.updates);
  }

  /** Step 4. Writes the dependent rows: grapheme sounds (graphemes) or word segments (words). Skipped for the other types. */
  private async writeSoundsAndSegments(unit: UnitHandle, adapter: UpsertAdapter, plan: UpsertPlan, createdIds: readonly string[]): Promise<void> {
    if (!adapter.writeDependents) return;
    await adapter.writeDependents(
      unit,
      plan.creates.map((write, n) => ({ ...write, id: createdIds[n] as string })),
      plan.updates,
    );
  }

  /** Step 5. Registers each created asset and touches each changed one from the rows as the unit now holds them: the registry table only. */
  private async writeRegistryEntries(unit: UnitHandle, adapter: UpsertAdapter, type: AssetType, plan: UpsertPlan, createdIds: readonly string[]): Promise<void> {
    const at = (this.deps.now ?? (() => new Date()))();
    const facts = new Map<string, UpsertRegistryFacts>((await adapter.registryFacts(unit, [...createdIds, ...plan.updates.map((u) => u.id)])).map((f) => [f.id, f]));
    const factsOf = (id: string): UpsertRegistryFacts => {
      const found = facts.get(id);
      if (!found) throw new Error(`No registry facts for asset ${id}`);
      return found;
    };
    for (const id of createdIds) {
      const { languageCode, text, keyText, contentFingerprint, audioFingerprint, soundAudio } = factsOf(id);
      await this.deps.registry.register(unit, { id, languageCode, type, text, keyText, contentFingerprint, audioFingerprint, soundAudio, at });
    }
    for (const { id } of plan.updates) {
      const { text, contentFingerprint, audioFingerprint, soundAudio } = factsOf(id);
      await this.deps.registry.touch(unit, id, { text, contentFingerprint, audioFingerprint, soundAudio, at });
    }
  }

  /** Step 6. The ids of every asset the call created or changed, for the write log. Writes nothing. */
  private collectTouched(plan: UpsertPlan, createdIds: readonly string[]): UpsertOutcome {
    return { plan, createdIds: [...createdIds], changedIds: plan.updates.map((update) => update.id) };
  }
}
