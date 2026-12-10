import { z } from 'zod';
import { defineTool, type RegisteredTool } from '@/features/mcp';
import type { AssetTypeAdapter } from './asset-types/adapter';
import { languageField } from './library.tool-schemas';
import type { ReferenceResolver } from './library.references';
import { MAX_UPSERT_ITEMS, planUpsert, type PlannerDeps, type UpsertPlan } from './library.upsert';
import { UpsertAssetsWorkflow } from './library.upsert.workflow';
import { invalidField, requireLanguage, type LibraryToolDeps } from './library.tool-support';
import { MATCHING_NOTES, UI_TEXT_NOTES } from './library.write-tools';

const resultSchema = z.object({
  dryRun: z.boolean().describe('true when nothing was written.'),
  applied: z.boolean().describe('true when the plan was applied.'),
  planHash: z.string().describe('Identifies this plan against this library; pass it back as expectedPlanHash when applying.'),
  created: z.array(z.object({ index: z.number(), text: z.string(), id: z.string().optional(), key: z.string().optional() })),
  changed: z.array(z.object({ index: z.number(), key: z.string(), before: z.record(z.string(), z.unknown()), after: z.record(z.string(), z.unknown()) })),
  unchanged: z.number().describe('How many items already match the library.'),
  conflicts: z.array(z.object({ item: z.unknown(), index: z.number(), reason: z.string() })),
});

/** The import order the tool description gives the model: later types name earlier ones. */
const IMPORT_ORDER = 'phonemes, then graphemes (add their sounds with "sounds"), then words (their segments need graphemes that already have sounds), then syllables and sentences; UI text (ui_text) translations once their English is imported';

/** `library_upsert_assets`: a dry run by default; the apply is the `UpsertAssetsWorkflow`. */
export function upsertTools(deps: LibraryToolDeps, adapters: readonly AssetTypeAdapter[], resolver: ReferenceResolver): RegisteredTool[] {
  const withUpsert = adapters.filter((a) => a.upsert);
  const [first, ...rest] = withUpsert.map((a) => a.type);
  if (first === undefined) return [];
  const types = withUpsert.map((a) => a.type);
  const byType = new Map(withUpsert.map((a) => [a.type, a]));

  const planner: PlannerDeps = {
    resolver,
    registry: async (language) =>
      new Map((await deps.listAssets(language)).map((row) => [row.id, { key: row.key, contentFingerprint: row.contentFingerprint, audioFingerprint: row.audioFingerprint }])),
    languageSoundIds: async (language) =>
      new Set((await deps.phonics.listGraphemes(language, '')).flatMap((grapheme) => grapheme.sounds.map((sound) => sound.id))),
  };
  const workflow = new UpsertAssetsWorkflow({ unitOfWork: deps.upsert.unitOfWork, registry: deps.upsert.registry, resolver, planner, gate: deps.upsert.gate, now: deps.upsert.now });

  const itemShapes = withUpsert.map((a) => `${a.type}: { ${Object.entries(a.upsert?.itemFields ?? {}).map(([name, schema]) => ((schema as z.ZodType).safeParse(undefined).success ? `${name}?` : name)).join(', ')} } (natural key: ${a.upsert?.keyField ?? ''})`).join('; ');

  const view = (plan: UpsertPlan, extra: { dryRun: boolean; applied: boolean; created?: { id: string; key: string }[] }) => ({
    dryRun: extra.dryRun,
    applied: extra.applied,
    planHash: plan.planHash,
    created: plan.created.map((entry, n) => ({ ...entry, ...(extra.created?.[n] ?? {}) })),
    changed: plan.changed,
    unchanged: plan.unchanged,
    conflicts: plan.conflicts,
  });

  return [
    defineTool({
      name: 'library_upsert_assets',
      title: 'Create or update library assets in bulk',
      description:
        `Imports up to ${String(MAX_UPSERT_ITEMS)} assets of ONE type (${types.join(', ')}) into a language, matching each item to an existing asset by its natural key (text; label for a phoneme; uiKey for a UI text) and creating or updating it. ` +
        'By default it is a dry run: nothing is written, and the result lists what would be created, changed (before and after) and left unchanged, any conflicts, and a planHash. ' +
        'Review it, then call again with dryRun false and expectedPlanHash set to that planHash to apply it (expectedPlanHash is required to apply: run a dry run first). The apply locks the assets it matches, plans again and refuses (CONFLICT, nothing written) unless that is the plan you reviewed, so any conflict, or a library that changed since the dry run, writes nothing: it is all or nothing. One import runs at a time: a CONFLICT that says an import is running means wait a moment and call again. It never deletes. ' +
        `Import order: ${IMPORT_ORDER}. Items of ${types.join(', ')}: ${itemShapes}. A grapheme's sounds are added, never removed. ${MATCHING_NOTES} ${UI_TEXT_NOTES}`,
      inputSchema: z
        .object({
          ...languageField,
          type: z.enum([first, ...rest] as [string, ...string[]]).describe(`The asset type of every item: ${types.join(', ')}.`),
          items: z.array(z.unknown()).describe(`The items, 1 to ${String(MAX_UPSERT_ITEMS)}.`),
          dryRun: z.boolean().default(true).describe('true (the default): only report the plan. false: apply it.'),
          expectedPlanHash: z.string().trim().min(1).max(128).optional().describe('The planHash of the dry run you reviewed. Required when dryRun is false; the apply is refused (CONFLICT) when the library no longer gives this plan.'),
        })
        .strict(),
      outputSchema: resultSchema,
      annotations: { readOnlyHint: false, destructiveHint: false, idempotentHint: true },
      requires: 'edit',
      handler: async (ctx, input) => {
        if (!input.dryRun && input.expectedPlanHash === undefined) throw invalidField('expectedPlanHash', 'expectedPlanHash is required to apply: run a dry run first and pass its planHash');
        await requireLanguage(deps, input.language);
        const adapter = byType.get(input.type);
        if (!adapter?.upsert) throw invalidField('type', `Unknown asset type "${input.type}" (supported: ${types.join(', ')})`);
        if (input.dryRun) return view(await planUpsert(planner, adapter.upsert, input.language, input.type, input.items), { dryRun: true, applied: false });

        // The apply plans again inside its transaction, under locks, and compares with the reviewed hash (`lockAndReplan`).
        const outcome = await workflow.apply(adapter.upsert, { language: input.language, type: input.type, items: input.items, expectedPlanHash: input.expectedPlanHash as string });
        const { plan } = outcome;
        ctx.touched([...outcome.createdIds, ...outcome.changedIds]);
        const keys = new Map((await deps.listAssets(input.language)).map((row) => [row.id, row.key]));
        return view(plan, {
          dryRun: false,
          applied: true,
          created: outcome.createdIds.map((id) => ({ id, key: keys.get(id) ?? '' })),
        });
      },
    }),
  ];
}
