import type { z } from 'zod';
import type { ToolContext } from '@/features/mcp';

/** The asset an update changes: its id and its language (a word's segments are resolved in it). */
export interface AssetTarget {
  id: string;
  language: string;
}

/**
 * One asset type behind the generic write tools (`library_create_asset`, `library_update_asset`,
 * `library_delete_asset`): its create and update fields, the shape of its view, and how it is created, updated and
 * deleted through the service layer. The tools build their `type` union from the registered adapters, so a new asset
 * type is one adapter and the tool list does not change.
 */
export interface AssetTypeAdapter {
  /** The `type` value of the tools' input. */
  readonly type: string;
  /** Fields of a create item, without `type` and `language`. */
  readonly createFields: z.ZodRawShape;
  /** Fields an update may change (all optional); never `language`. */
  readonly updateFields: z.ZodRawShape;
  /** Fields of the view a create or an update answers with, without `type` and `key` (the tool adds those). */
  readonly viewFields: z.ZodRawShape;
  create: (ctx: ToolContext, language: string, input: Record<string, unknown>) => Promise<{ id: string; view: Record<string, unknown> }>;
  update: (ctx: ToolContext, target: AssetTarget, input: Record<string, unknown>) => Promise<Record<string, unknown>>;
  /** Deletes the asset and the files it owns; refused while content references it. */
  remove: (ctx: ToolContext, id: string) => Promise<void>;
}

type Parsed<S extends z.ZodRawShape> = z.output<z.ZodObject<S>>;

/** Keeps an adapter's code typed by its own schemas; the erasure to `Record<string, unknown>` happens here once. */
export function defineAdapter<C extends z.ZodRawShape, U extends z.ZodRawShape, V extends z.ZodRawShape>(definition: {
  type: string;
  createFields: C;
  updateFields: U;
  viewFields: V;
  create: (ctx: ToolContext, language: string, input: Parsed<C>) => Promise<{ id: string; view: Parsed<V> }>;
  update: (ctx: ToolContext, target: AssetTarget, input: Parsed<U>) => Promise<Parsed<V>>;
  remove: (ctx: ToolContext, id: string) => Promise<void>;
}): AssetTypeAdapter {
  return {
    type: definition.type,
    createFields: definition.createFields,
    updateFields: definition.updateFields,
    viewFields: definition.viewFields,
    // The tools parse the input with these same fields before calling, so the input is a `Parsed<C>`.
    create: (ctx, language, input) => definition.create(ctx, language, input as Parsed<C>),
    update: (ctx, target, input) => definition.update(ctx, target, input as Parsed<U>),
    remove: definition.remove,
  };
}
