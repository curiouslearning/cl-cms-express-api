import { z } from 'zod';
import { TYPED_TEXT } from '@/features/mcp';
import { GAME_ASSET_TYPES } from '@/shared/data/asset-registry';
import { dryRunBodySchema, fileSchema, rulesSchema, saveBodySchema } from '../requirements.validation';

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

/** Spec 086: requirements_list_missing takes the check's input and a cap on the failing items named per rule. */
export const requirementsMissingInput = requirementsCheckInput
  .extend({
    maxItemsPerRule: z
      .number()
      .int()
      .min(1)
      .max(200)
      .default(50)
      .describe('At most this many failing items are named per rule (1 to 200, default 50); failingTotal gives the full count.'),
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

const failedCheck = z.object({
  type: validationType,
  severity,
  measured: z.number().nullable().describe('Characters for maxTextLength, stones for maxStones, null for audioRequired.'),
});

/** Spec 086: what a game still needs in a language: the check's rules that are not complete, per type and per rule. */
export const requirementsMissingOutput = z.object({
  engineSlug: z.string(),
  coreSlug: z.string().nullable(),
  languageCode: z.string(),
  status: z
    .enum(['complete', 'warnings', 'blocking', 'no-requirements'])
    .describe("requirements_check's status: complete (nothing missing), warnings, blocking, or no-requirements (no list)."),
  app: z
    .object({
      appKey: z.string(),
      appId: z.string(),
      state: z.enum(['on', 'off', 'removed']),
      visible: z.boolean().describe('True when Publish ships the app: state on and no problems.'),
      problems: z.array(z.looseObject({ code: z.string() })).describe('What keeps the app from being published (language_apps_list explains them).'),
    })
    .nullable()
    .describe(
      "The language's app entry for the game (language_apps_list) whose key is exactly the engine (ftm) or engine:book (crwp:the-cat). Null when the language has no app with exactly this key: a book engine's apps are keyed by book, so pass coreSlug for a book engine.",
    ),
  byType: z
    .array(
      z.object({
        assetType: z.enum(GAME_ASSET_TYPES),
        short: z
          .number()
          .describe("How many more passing items of the type its rules need, summed over them: items failing a blocking check count here until fixed; an upper bound when the type's rules overlap."),
        missingAudio: z
          .number()
          .describe('Items of the type (counted once) that are not fully recorded: they fail an audioRequired check (a recording, a sound, is missing).'),
        failingItems: z.number().describe('Items of the type (counted once) that fail any check.'),
      }),
    )
    .describe('One entry per asset type with a gap, in the order grapheme, phoneme, syllable, word, sentence.'),
  rules: z
    .array(
      z.object({
        key: z.string(),
        label: z.string().describe(TYPED_TEXT),
        assetType: z.enum(GAME_ASSET_TYPES),
        origin: z.enum(['engine', 'core']),
        needed: z.number(),
        matching: z.number(),
        passing: z.number(),
        short: z.number().describe('How many more passing items are needed (0 when only failing items are the gap).'),
        status: z.enum(['warnings', 'blocking']),
        allMustPass: z.boolean().describe('When true, every matching item must pass, and minCount is a floor (as requirements_check gives it).'),
        note: z.string().nullable().describe(`Why the rule matched nothing (its "used by" app no longer exists), or null. It may quote a value: ${TYPED_TEXT}`),
        failing: z
          .array(z.object({ key: z.string(), text: z.string().describe(TYPED_TEXT), failed: z.array(failedCheck) }))
          .describe('Matching items that fail a check, at most maxItemsPerRule of them (default 50, at most 200).'),
        failingTotal: z.number().describe('How many matching items fail a check in all.'),
        failingTruncated: z.boolean().describe('True when failing names fewer items than failingTotal.'),
      }),
    )
    .describe("The check's rules that are not complete; complete rules are left out."),
});

// ---- The admin tools (Git Issue #113): REST's admin-only bodies (requirements.validation.ts), with the scope ----------

const rules = rulesSchema.describe(
  'The rules (at most 100): each a key (lower-case letters, digits and dashes, unique in the list), a label, an assetType, an optional filter (tag, words only; usedBy "any", "none" or an app id), a minCount, optional allMustPass, and validations (audioRequired, maxTextLength, maxStones for words, each once, blocking or warning). A game\'s list needs at least one rule; a book\'s holds only its additions and replacements.',
);

export const requirementsSaveInput = z
  .object({
    engineSlug,
    coreSlug,
    note: saveBodySchema.shape.note.describe('Why the list changed (at most 2000 characters).'),
    rules,
    baseRevision: saveBodySchema.shape.baseRevision.describe(
      "The list's latest version your rules start from (null for its first): another save since then is a CONFLICT. Leave it out to save regardless.",
    ),
  })
  .strict();

export const requirementsDryRunInput = z
  .object({ engineSlug, coreSlug, language: dryRunBodySchema.shape.language.describe('The language code to check, as languages_list gives it.'), rules })
  .strict();

export const requirementsImportInput = z
  .object({
    engineSlug,
    coreSlug,
    file: fileSchema.describe('The asset-requirements.json file, as an engine or book ZIP carries it: { formatVersion: 1, note?, rules }.'),
  })
  .strict();

export const requirementsActivateInput = z
  .object({ engineSlug, coreSlug, revision: z.number().int().min(1).describe('The version to put in force (1, 2, ...).') })
  .strict();

/** One version, as `GET …/versions/:revision` answers it. */
export const requirementVersionOutput = z.object({
  engineSlug: z.string(),
  coreSlug: z.string().nullable(),
  revision: z.number(),
  note: z.string(),
  rules: z.array(rule),
  source: z.enum(['admin', 'import', 'package']).describe('Saved by an admin, imported from a file, or read from an uploaded ZIP.'),
  active: z.boolean().describe('True for the one version in force.'),
  savedAt: z.string(),
  savedBy: z.string().describe('The email of the admin who saved it.'),
});

export const requirementImportOutput = requirementVersionOutput.extend({
  created: z.boolean().describe("False when the file's rules equal one of the list's versions (this one): nothing was saved."),
});
