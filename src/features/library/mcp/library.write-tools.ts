import { z } from 'zod';
import { defineTool, type RegisteredTool } from '@/features/mcp';
import { NotFoundError } from '@/shared/http/errors';
import type { AssetTypeAdapter } from './asset-types/adapter';
import { languageField, refShape, ONE_OF_MESSAGE, exactlyOne, type AssetRef } from './library.tool-schemas';
import { invalidField, parseOrInvalid, requireLanguage, resolveAssetId, withUsagesOnReferenced, type LibraryToolDeps, type RegistryAsset } from './library.tool-support';

const WRITE = { readOnlyHint: false, destructiveHint: false } as const;

/** What a model needs to know to write text, segments and keys the way the library stores them. */
export const MATCHING_NOTES =
  'Text matching is exact: case-sensitive and NFC, so "C" and "c" are different graphemes (their keys are like en.grapheme.c and en.grapheme.c-2). "language" is case-sensitive: call languages_list for the codes. ' +
  'A word\'s "segments" are in logical reading order, first sound first, and are never reversed for right-to-left scripts (Arabic, Urdu, Hebrew); leave out direction marks (U+200E, U+200F) and zero-width spaces; ZWNJ and ZWJ change meaning and are kept. ' +
  'A grapheme with several sounds needs the { "grapheme": "th", "phoneme": "ð" } form in a segment.';

/** What a model needs to know to write UI text (Git Issue #43, piece 3). */
export const UI_TEXT_NOTES =
  'A ui_text translation needs the English string of its uiKey and keeps its {placeholders}; it is saved as a draft, and a person approves it in the CMS (library_list_ui_text_to_translate lists what a language needs).';

const isOptional = (schema: z.ZodType): boolean => schema.safeParse(undefined).success;

/** "phoneme: label, ipa?" for each adapter: what the tool description tells the model about the fields. */
const fieldsOf = (adapters: readonly AssetTypeAdapter[], pick: (a: AssetTypeAdapter) => z.ZodRawShape): string =>
  adapters
    .map((a) => `${a.type}: ${Object.entries(pick(a)).map(([name, schema]) => (isOptional(schema as z.ZodType) ? `${name}?` : name)).join(', ') || '(none)'}`)
    .join('; ');

type Loose = Record<string, unknown>;

type JsonSchema = Record<string, unknown>;

const unitOf = (json: JsonSchema): string => (json['maxLength'] !== undefined ? 'characters' : json['maxItems'] !== undefined ? 'items' : '');
const limitOf = (json: JsonSchema): number | undefined => (json['maxLength'] ?? json['maxItems'] ?? json['maximum']) as number | undefined;

/**
 * The update fields of every adapter in one object: `library_update_asset` takes the asset's type from the registry, so
 * its schema is the union of all the adapters' fields, and each adapter checks its own. Two adapters may declare a
 * field of the same name only when it holds the same kind of value (registration fails otherwise, naming the field);
 * when their limits differ, the schema takes the widest and its description lists each type's limit, so the model is
 * told ("max 100 characters for word, phoneme; 500 for sentence") rather than silently given one of them.
 */
export function mergeUpdateFields(adapters: readonly AssetTypeAdapter[]): z.ZodRawShape {
  const byName = new Map<string, { type: string; schema: z.ZodType; json: JsonSchema }[]>();
  for (const adapter of adapters) {
    for (const [name, schema] of Object.entries(adapter.updateFields)) {
      const json = z.toJSONSchema(schema as z.ZodType, { io: 'input', unrepresentable: 'any' }) as JsonSchema;
      byName.set(name, [...(byName.get(name) ?? []), { type: adapter.type, schema: schema as z.ZodType, json }]);
    }
  }
  const merged: Record<string, z.ZodType> = {};
  for (const [name, entries] of byName) {
    const kinds = new Set(entries.map((entry) => JSON.stringify(entry.json['type'] ?? entry.json['anyOf'] ?? entry.json['enum'] ?? null)));
    if (kinds.size > 1) {
      throw new Error(`The asset type adapters ${entries.map((e) => e.type).join(', ')} declare the update field "${name}" with different kinds of value; rename one of them or give them the same kind`);
    }
    const limits = new Map<string, { limit: number | undefined; unit: string; types: string[] }>();
    for (const { type, json } of entries) {
      const { description: _d, title: _t, ...shape } = json;
      const key = JSON.stringify(shape);
      limits.set(key, { limit: limitOf(json), unit: unitOf(json), types: [...(limits.get(key)?.types ?? []), type] });
    }
    const first = entries[0];
    if (!first) continue;
    if (limits.size === 1) {
      merged[name] = first.schema;
      continue;
    }
    const groups = [...limits.values()].sort((a, b) => (b.limit ?? 0) - (a.limit ?? 0));
    const widest = entries.find((entry) => limitOf(entry.json) === groups[0]?.limit) ?? first;
    const detail = groups
      .map((group, n) => (n === 0 ? `max ${String(group.limit ?? '')} ${group.unit}`.trim() : String(group.limit ?? '')) + ` for ${group.types.join(', ')}`)
      .join('; ');
    // The widest group reads "max 500 characters for sentence"; the others "100 for word, phoneme".
    merged[name] = widest.schema.describe(`${(typeof first.json['description'] === 'string' ? first.json['description'] : name)} Limits by type: ${detail}.`);
  }
  return merged;
}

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
  const mergedUpdateFields = mergeUpdateFields(adapters);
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
      description: `Creates one asset in a language library and returns it with its stable key. Set "type" (${types}) and "language"; the other fields depend on the type. Create fields: ${fieldsOf(adapters, (a) => a.createFields)}. A duplicate text or label in the language is a CONFLICT. ${MATCHING_NOTES} ${UI_TEXT_NOTES}`,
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
      description: `Changes fields of one asset, named by "id" or "key". Its id and key never change, and the language cannot be changed. Only fields that apply to the asset's type are accepted. Update fields: ${fieldsOf(adapters, (a) => a.updateFields)}. ${UI_TEXT_NOTES}`,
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
        'Deletes one asset, named by "id" or "key", and its image file; earlier recordings are kept. An asset that app contents use is refused with REFERENCED and the list of usages; one holding a file the apps are served is FORBIDDEN (a person signed in to the CMS deletes it); its key stays reserved afterwards. This cannot be undone.',
      inputSchema: z.object({ ...refShape }).strict().refine((value) => exactlyOne(value), { message: ONE_OF_MESSAGE }),
      outputSchema: z.object({ deleted: z.literal(true), id: z.string(), key: z.string() }),
      annotations: { ...WRITE, destructiveHint: true, idempotentHint: false },
      requires: 'edit',
      handler: async (ctx, input) => {
        const id = await resolveAssetId(deps, input);
        const row = await registryRow(id);
        await withUsagesOnReferenced(deps, id, () => adapterOf(row).remove(ctx, id));
        ctx.touched([id]);
        return { deleted: true as const, id, key: row.key };
      },
    }),
  ];
}
