import type { z } from 'zod';
import type { ToolContext } from '@/features/mcp';
import type { UploadedFile } from '@/shared/http/multipart';
import type { UpsertAdapter } from './upsert';

/** The asset an update changes: its id and its language (a word's segments are resolved in it). */
export interface AssetTarget {
  id: string;
  language: string;
}

/** Audio or image files of an asset type: the tools check and unpack the payload; the adapter stores it. */
export interface AssetMediaAdapter {
  /** Stores `file` for the asset (for a grapheme's audio, on the sound `soundId`), with the sender's `note` about a recording. The file's temp copy is removed by the caller. */
  set: (ctx: ToolContext, target: AssetTarget, soundId: string | undefined, file: UploadedFile, note?: string | null) => Promise<void>;
  /** Removes the file (a no-op when there is none). */
  remove: (ctx: ToolContext, target: AssetTarget, soundId: string | undefined) => Promise<void>;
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
  /** Present when the type has audio (`library_set_audio`, `library_remove_audio`). */
  readonly audio?: AssetMediaAdapter;
  /** Present when the type has an image (`library_set_image`, `library_remove_image`). */
  readonly image?: AssetMediaAdapter;
  /** Present when the type can be imported in bulk (`library_upsert_assets`). */
  readonly upsert?: UpsertAdapter;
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
  audio?: AssetMediaAdapter;
  image?: AssetMediaAdapter;
  upsert?: UpsertAdapter;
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
    ...(definition.audio ? { audio: definition.audio } : {}),
    ...(definition.image ? { image: definition.image } : {}),
    ...(definition.upsert ? { upsert: definition.upsert } : {}),
  };
}
