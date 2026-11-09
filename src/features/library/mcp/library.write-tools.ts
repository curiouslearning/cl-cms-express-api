import { z } from 'zod';
import { defineTool, type RegisteredTool } from '@/features/mcp';
import { AppError, NotFoundError, ReferencedError } from '@/shared/http/errors';
import type { AssetTypeAdapter } from './asset-types/adapter';
import { languageField, refShape, ONE_OF_MESSAGE, exactlyOne, type AssetRef } from './library.tool-schemas';
import { invalidField, parseOrInvalid, requireLanguage, resolveAssetId, type LibraryToolDeps, type RegistryAsset } from './library.tool-support';

/** 409 `REFERENCED` that carries the usages as well as the count (a REST client gets them from the usages route). */
class ReferencedWithUsages extends AppError {
  constructor(message: string, contentCount: unknown, usages: unknown) {
    super(409, 'REFERENCED', message, { contentCount, usages });
  }
}

const WRITE = { readOnlyHint: false, destructiveHint: false } as const;

const isOptional = (schema: z.ZodType): boolean => schema.safeParse(undefined).success;

/** "phoneme: label, ipa?" for each adapter: what the tool description tells the model about the fields. */
const fieldsOf = (adapters: readonly AssetTypeAdapter[], pick: (a: AssetTypeAdapter) => z.ZodRawShape): string =>
  adapters
    .map((a) => `${a.type}: ${Object.entries(pick(a)).map(([name, schema]) => (isOptional(schema as z.ZodType) ? `${name}?` : name)).join(', ') || '(none)'}`)
    .join('; ');

type Loose = Record<string, unknown>;

/** `library_create_asset`, `library_update_asset`, `library_delete_asset`: generic over the adapters' asset types. */
export function writeTools(deps: LibraryToolDeps, adapters: readonly AssetTypeAdapter[]): RegisteredTool[] {
  const byType = new Map(adapters.map((adapter) => [adapter.type, adapter]));
  const types = adapters.map((a) => a.type).join(', ');
  const [first, ...rest] = adapters;
  if (!first) throw new Error('The library tools need at least one asset type adapter');

  const createInput = z.discriminatedUnion(
    'type',
    [first, ...rest].map((a) =>
      z.object({ type: z.literal(a.type).describe(`The asset type: ${types}.`), ...languageField, ...a.createFields }).strict(),
    ) as unknown as [z.ZodObject, ...z.ZodObject[]],
  ) as unknown as z.ZodType<{ type: string; language: string } & Loose>;

  const viewOutput = z.discriminatedUnion(
    'type',
    [first, ...rest].map((a) => z.object({ type: z.literal(a.type), key: z.string(), ...a.viewFields })) as unknown as [z.ZodObject, ...z.ZodObject[]],
  ) as unknown as z.ZodType<Loose>;

  // The type of an asset is not an input of update and delete: it comes from the registry, so every field of every
  // type is accepted here and the asset's own adapter checks the ones that apply to it.
  const mergedUpdateFields: z.ZodRawShape = Object.assign({}, ...adapters.map((a) => a.updateFields)) as z.ZodRawShape;
  const updateInput = z
    .object({ ...refShape, ...mergedUpdateFields })
    .strict()
    .refine((value) => exactlyOne(value), { message: ONE_OF_MESSAGE }) as unknown as z.ZodType<AssetRef & Loose>;

  const registryRow = async (id: string): Promise<RegistryAsset> => {
    const row = await deps.findAssetById(id);
    if (!row) throw new NotFoundError(`Library asset "${id}" not found`);
    return row;
  };
  const adapterOf = (row: RegistryAsset): AssetTypeAdapter => {
    const adapter = byType.get(row.type);
    if (!adapter) throw invalidField('type', `Assets of type "${row.type}" cannot be changed with this tool (supported: ${types})`);
    return adapter;
  };
  const withKey = async (type: string, id: string, view: Loose): Promise<Loose> => ({ type, key: (await registryRow(id)).key, ...view });

  return [
    defineTool({
      name: 'library_create_asset',
      title: 'Create a library asset',
      description: `Creates one asset in a language library and returns it with its stable key. Set "type" (${types}) and "language"; the other fields depend on the type. Create fields: ${fieldsOf(adapters, (a) => a.createFields)}. A duplicate text or label in the language is a CONFLICT.`,
      inputSchema: createInput,
      outputSchema: viewOutput,
      annotations: { ...WRITE, idempotentHint: false },
      requires: 'edit',
      handler: async (ctx, input) => {
        const { type, language, ...fields } = input;
        const adapter = byType.get(type);
        if (!adapter) throw invalidField('type', `Unknown asset type "${type}" (supported: ${types})`);
        await requireLanguage(deps, language);
        const created = await adapter.create(ctx, language, fields);
        ctx.touched([created.id]);
        return withKey(type, created.id, created.view);
      },
    }),
    defineTool({
      name: 'library_update_asset',
      title: 'Update a library asset',
      description: `Changes fields of one asset, named by "id" or "key". Its id and key never change, and the language cannot be changed. Only fields that apply to the asset's type are accepted. Update fields: ${fieldsOf(adapters, (a) => a.updateFields)}.`,
      inputSchema: updateInput,
      outputSchema: viewOutput,
      annotations: { ...WRITE, idempotentHint: true },
      requires: 'edit',
      handler: async (ctx, input) => {
        const { id: givenId, key, ...fields } = input;
        const id = await resolveAssetId(deps, { id: givenId, key });
        const row = await registryRow(id);
        const adapter = adapterOf(row);
        const checked = parseOrInvalid(z.object(adapter.updateFields).strict() as z.ZodType<Loose>, fields);
        const view = await adapter.update(ctx, { id, language: row.languageCode }, checked);
        ctx.touched([id]);
        return { type: row.type, key: row.key, ...view };
      },
    }),
    defineTool({
      name: 'library_delete_asset',
      title: 'Delete a library asset',
      description:
        'Deletes one asset, named by "id" or "key", and its audio or image files. An asset that app contents use is refused with REFERENCED and the list of usages; its key stays reserved afterwards. This cannot be undone.',
      inputSchema: z.object({ ...refShape }).strict().refine((value) => exactlyOne(value), { message: ONE_OF_MESSAGE }),
      outputSchema: z.object({ deleted: z.literal(true), id: z.string(), key: z.string() }),
      annotations: { ...WRITE, destructiveHint: true, idempotentHint: false },
      requires: 'edit',
      handler: async (ctx, input) => {
        const id = await resolveAssetId(deps, input);
        const row = await registryRow(id);
        try {
          await adapterOf(row).remove(ctx, id);
        } catch (error: unknown) {
          if (error instanceof ReferencedError) {
            const usages = await deps.library.read.usages(id).catch(() => []);
            throw new ReferencedWithUsages(error.message, (error.details as { contentCount?: unknown } | undefined)?.contentCount, usages);
          }
          throw error;
        }
        ctx.touched([id]);
        return { deleted: true as const, id, key: row.key };
      },
    }),
  ];
}
