import { z } from 'zod';
import { defineTool, type RegisteredTool } from '@/features/mcp';
import { AppError } from '@/shared/http/errors';
import type { AssetTypeAdapter } from './asset-types/adapter';
import { languageField } from './library.tool-schemas';
import type { ReferenceResolver } from './library.references';
import { MAX_UPSERT_ITEMS, planUpsert, type PlannerDeps, type UpsertPlan } from './library.upsert';
import { UpsertAssetsWorkflow } from './library.upsert.workflow';
import { invalidField, requireLanguage, type LibraryToolDeps } from './library.tool-support';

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
const IMPORT_ORDER = 'phonemes, then graphemes (add their sounds with "sounds"), then words (their segments need graphemes that already have sounds), then syllables and sentences';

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
  const workflow = new UpsertAssetsWorkflow({ unitOfWork: deps.upsert.unitOfWork, registry: deps.upsert.registry, resolver, now: deps.upsert.now });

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
        `Imports up to ${String(MAX_UPSERT_ITEMS)} assets of ONE type (${types.join(', ')}) into a language, matching each item to an existing asset by its natural key (text; label for a phoneme) and creating or updating it. ` +
        'By default it is a dry run: nothing is written, and the result lists what would be created, changed (before and after) and left unchanged, any conflicts, and a planHash. ' +
        'Review it, then call again with dryRun false (and expectedPlanHash set to that planHash) to apply it: all or nothing, so any conflict, or a library that changed in between, refuses the apply (CONFLICT) and writes nothing. It never deletes. ' +
        `Import order: ${IMPORT_ORDER}. Items of ${types.join(', ')}: ${itemShapes}. Matching by text is exact (case-sensitive, NFC). A grapheme's sounds are added, never removed. ` +
        'A grapheme with several sounds needs the { grapheme, phoneme } form in word segments.',
      inputSchema: z
        .object({
          ...languageField,
          type: z.enum([first, ...rest] as [string, ...string[]]).describe(`The asset type of every item: ${types.join(', ')}.`),
          items: z.array(z.unknown()).describe(`The items, 1 to ${String(MAX_UPSERT_ITEMS)}.`),
          dryRun: z.boolean().default(true).describe('true (the default): only report the plan. false: apply it.'),
          expectedPlanHash: z.string().trim().min(1).max(128).optional().describe('The planHash of the dry run you reviewed; the apply is refused when the library no longer gives this plan.'),
        })
        .strict(),
      outputSchema: resultSchema,
      annotations: { readOnlyHint: false, destructiveHint: false, idempotentHint: true },
      requires: 'edit',
      handler: async (ctx, input) => {
        await requireLanguage(deps, input.language);
        const adapter = byType.get(input.type);
        if (!adapter?.upsert) throw invalidField('type', `Unknown asset type "${input.type}" (supported: ${types.join(', ')})`);
        const plan = await planUpsert(planner, adapter.upsert, input.language, input.type, input.items);
        if (input.dryRun) return view(plan, { dryRun: true, applied: false });

        // The hash is checked before the transaction opens: a stale plan writes nothing and takes no lock.
        if (input.expectedPlanHash !== undefined && input.expectedPlanHash !== plan.planHash) {
          throw new AppError(409, 'CONFLICT', 'The library changed since the dry run. Run library_upsert_assets again with dryRun true and review the new plan');
        }
        if (plan.conflicts.length > 0) {
          throw new AppError(409, 'CONFLICT', `The plan has ${String(plan.conflicts.length)} conflict${plan.conflicts.length === 1 ? '' : 's'} and nothing was written; fix the items listed in the details and dry-run again`, { conflicts: plan.conflicts });
        }
        const outcome = await workflow.apply(adapter.upsert, input.type, plan);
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
