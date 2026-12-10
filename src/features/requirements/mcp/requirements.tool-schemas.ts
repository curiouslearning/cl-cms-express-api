import { z } from 'zod';
import { GAME_ASSET_TYPES } from '@/shared/data/asset-registry';

/** As the REST routes' `:slug` and `:core` (requirements.routes.ts). */
const slug = z.string().trim().min(1).max(64);

const engineSlug = slug.describe('The engine, as engines_list gives it (e.g. "ftm").');
const coreSlug = slug
  .optional()
  .describe("A book of the engine (engines_list_cores gives them). Leave it out for the engine's own list.");

export const requirementsScopeInput = z.object({ engineSlug, coreSlug }).strict();

export const requirementsCheckInput = z
  .object({
    engineSlug,
    coreSlug,
    // As REST's `?language=` (requirements.routes.ts).
    language: z.string().trim().min(1).max(64).describe('The language code to check, as languages_list gives it.'),
  })
  .strict();

const severity = z.enum(['blocking', 'warning']);
const validationType = z.enum(['audioRequired', 'maxTextLength', 'maxStones']);
const validation = z.discriminatedUnion('type', [
  z.object({ type: z.literal('audioRequired'), severity }),
  z.object({ type: z.literal('maxTextLength'), severity, max: z.number() }),
  z.object({ type: z.literal('maxStones'), severity, max: z.number() }),
]);

const rule = z.object({
  key: z.string(),
  label: z.string(),
  assetType: z.enum(GAME_ASSET_TYPES),
  filter: z.object({ tag: z.string().optional(), usedBy: z.string().optional() }),
  minCount: z.number().describe('How many items of the type (and filter) the game needs at least.'),
  allMustPass: z.boolean().optional().describe('When true, every matching item must pass, and minCount is a floor.'),
  validations: z.array(validation).describe('What each item is checked for: audio, text length, stones (words).'),
});

const source = z
  .enum(['admin', 'import', 'package', 'built-in', 'dry-run'])
  .describe('Where the list came from: saved by an admin, imported from a file, read from an uploaded ZIP, or the built-in draft.');

/** The list in force, as `GET /api/requirements/:slug[/cores/:core]` answers it. */
export const requirementListOutput = z.object({
  engineSlug: z.string(),
  coreSlug: z.string().nullable(),
  revision: z.number().nullable().describe('The active version; null for the built-in draft.'),
  source,
  note: z.string(),
  rules: z.array(rule),
  savedAt: z.string().nullable(),
  savedBy: z.string().nullable().describe('The email of the admin who saved it (PIN P10: shown as REST shows it); null for the built-in draft.'),
});

const status = z.enum(['complete', 'warnings', 'blocking']);
const listRef = z.object({ revision: z.number().nullable(), source }).nullable();

/** The check, as `GET /api/requirements/:slug[/cores/:core]/check?language=` answers it (no matched items). */
export const requirementsCheckOutput = z.object({
  engineSlug: z.string(),
  coreSlug: z.string().nullable(),
  languageCode: z.string(),
  engineList: listRef.describe("The engine's list that was checked, or null when the engine has none."),
  coreList: listRef.describe("The book's own list, or null (always null when checking an engine)."),
  status: z
    .enum(['complete', 'warnings', 'blocking', 'no-requirements'])
    .describe('The worst rule: complete, warnings or blocking; no-requirements when neither the engine nor the book has a list.'),
  rules: z.array(
    z.object({
      key: z.string(),
      label: z.string(),
      assetType: z.enum(GAME_ASSET_TYPES),
      needed: z.number(),
      allMustPass: z.boolean(),
      matching: z.number().describe('Library items of the type that match the filter.'),
      passing: z.number().describe('Matching items that pass every blocking check.'),
      short: z.number().describe('How many more passing items are needed (0 when met).'),
      status,
      failures: z
        .array(
          z.object({
            id: z.string(),
            key: z.string(),
            text: z.string(),
            failed: z.array(
              z.object({
                type: validationType,
                severity,
                measured: z.number().nullable().describe('Characters for maxTextLength, stones for maxStones, null for audioRequired.'),
              }),
            ),
          }),
        )
        .describe('Matching items that fail at least one check, with what failed.'),
      origin: z.enum(['engine', 'core']).describe("Whether the rule comes from the engine's list or the book's."),
      replaces: z.boolean().describe("True for a book's rule that takes the place of the engine's rule with the same key."),
      note: z.string().nullable(),
    }),
  ),
});
