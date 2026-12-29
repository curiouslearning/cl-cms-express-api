import type { SoundAudio } from '@/shared/data/asset-registry';
import type { z } from 'zod';
import type { UnitHandle } from '@/shared/data/unit-of-work';

/** An asset that exists in the language, as the planner compares it with an item. */
export interface ExistingAsset {
  id: string;
  /** The item's fields as stored (same names as `UpsertAdapter.fieldsOf`), for comparison and the dry run's `before`. */
  fields: Record<string, unknown>;
  /** The ids the item's reference field points at now (a word's segment sounds, a grapheme's phoneme ids). */
  references: readonly string[];
}

/** One write the plan makes: a new asset (all fields) or a change to `id` (the changed fields only). */
export interface PlannedWrite {
  /** Position of the item in the call. */
  index: number;
  id?: string;
  fields: Record<string, unknown>;
  /** The resolved reference ids to set (replace mode: all of them) or add (add mode: only the new ones). */
  references: readonly string[];
  /** For a change in `replace` mode: the reference list changes (it may become empty, which `references` alone cannot say). */
  referencesChanged?: boolean;
}

/** What the registry stores for a written asset. */
export interface UpsertRegistryFacts {
  id: string;
  languageCode: string;
  text: string;
  /** What the key's slug is made from when it isn't the text (a UI text's app key). */
  keyText?: string | undefined;
  contentFingerprint: string;
  audioFingerprint: string | null;
  /** A grapheme's: the recording of each sound that has one (Git Issue #39). */
  soundAudio?: readonly SoundAudio[] | undefined;
}

/**
 * How one asset type takes part in `library_upsert_assets`: the shape of its items, how an item is compared with what
 * exists, and how the planned writes reach the type's own tables. The planner and the `UpsertAssetsWorkflow` are
 * generic over it, so a new asset type is one adapter (SC-004). `writeAssets`, `writeDependents` and `registryFacts`
 * write nothing but the type's own tables and never a registry row: the workflow owns the registry.
 */
export interface UpsertAdapter {
  /** The item's fields, natural key first; the item is parsed strictly with them. */
  readonly itemFields: z.ZodRawShape;
  /** The item field that is the natural key within the language (`text` or `label`). */
  readonly keyField: string;
  /** The item's fields as they would be stored (defaults applied for a new asset), key included. */
  fieldsOf: (item: Record<string, unknown>) => Record<string, unknown>;
  /** A field's value as the service stores it, applied to both sides before they are compared (default: as it is). */
  normalizeField?: (name: string, value: unknown) => unknown;
  /**
   * The type's own checks of the valid items against the library, by position in the call: each reason makes that
   * item a conflict (a UI text needs its English and its placeholders). It may refuse the whole call (VALIDATION).
   */
  check?: (language: string, items: ReadonlyMap<number, Record<string, unknown>>) => Promise<ReadonlyMap<number, string>>;
  /** The item field holding references to other assets, when the type has one. */
  readonly references?: {
    /** The field name in the item and in `before`/`after` (`segments`, `sounds`). */
    field: string;
    /** The resolver slot its values are resolved in. */
    slot: string;
    /** `replace`: the field is the whole list (a word's segments). `add`: values are added, never removed (a grapheme's sounds). */
    mode: 'replace' | 'add';
  };
  /** Every asset of the language by natural key. */
  existing: (language: string) => Promise<Map<string, ExistingAsset>>;
  /** Step 1 (`lockAndReplan`): locks the asset rows with these ids `FOR UPDATE` in the unit (REST writes to them wait until it ends), and for a grapheme the rows whose sounds change too. */
  lockExisting: (unit: UnitHandle, ids: readonly string[]) => Promise<void>;
  /** Step 2 (`writeAssets`): inserts and updates the asset rows; returns the ids of the created ones, in order. */
  writeAssets: (unit: UnitHandle, language: string, creates: readonly PlannedWrite[], updates: readonly (PlannedWrite & { id: string })[]) => Promise<string[]>;
  /** Step 3 (`writeSoundsAndSegments`): the type's dependent rows (grapheme sounds, word segments), for new and changed assets. */
  writeDependents?: (unit: UnitHandle, creates: readonly (PlannedWrite & { id: string })[], updates: readonly (PlannedWrite & { id: string })[]) => Promise<void>;
  /** The registry facts of these assets as the unit sees them. */
  registryFacts: (unit: UnitHandle, ids: readonly string[]) => Promise<UpsertRegistryFacts[]>;
}
