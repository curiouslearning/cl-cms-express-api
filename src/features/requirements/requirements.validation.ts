import { z } from 'zod';
import { GAME_ASSET_TYPES } from '@/shared/data/asset-registry';
import type { Rule } from './requirements.types';

const severitySchema = z.enum(['blocking', 'warning']);

/** The validation catalogue (D5), as a list takes it. */
const validationSchema = z.discriminatedUnion('type', [
  z.object({ type: z.literal('audioRequired'), severity: severitySchema }).strict(),
  z.object({ type: z.literal('maxTextLength'), severity: severitySchema, max: z.number().int().min(1).max(1000) }).strict(),
  z.object({ type: z.literal('maxStones'), severity: severitySchema, max: z.number().int().min(1).max(100) }).strict(),
]);

/**
 * The library's own "used by" values (library.validation.ts): `any`, `none` or an app id. Whether the app exists is
 * the service's to check (finding 2).
 */
const usedBySchema = z
  .string()
  .trim()
  .refine((value) => value === 'any' || value === 'none' || z.uuid().safeParse(value).success, 'Used by takes "any", "none" or an app id');

/** PIN: rule keys are lower-case letters, digits and dashes, and unique within a list (the service checks that). */
const ruleSchema = z
  .object({
    key: z
      .string()
      .max(64)
      .regex(/^[a-z0-9][a-z0-9-]*$/, 'Use lower-case letters, digits and dashes'),
    label: z.string().trim().min(1).max(200),
    assetType: z.enum(GAME_ASSET_TYPES),
    filter: z
      .object({
        // N4: the library's own limits for a tag filter (library.validation.ts).
        tag: z.string().normalize('NFC').trim().min(1).max(40, 'A tag has at most 40 characters').optional(),
        usedBy: usedBySchema.optional(),
      })
      .strict()
      .default({}),
    minCount: z.number().int().min(0).max(100_000),
    allMustPass: z.boolean().optional(),
    validations: z.array(validationSchema).max(20).default([]),
  })
  .strict()
  .superRefine((rule, ctx) => {
    const stones = rule.validations.findIndex((validation) => validation.type === 'maxStones');
    if (stones !== -1 && rule.assetType !== 'word') {
      ctx.addIssue({ code: 'custom', path: ['validations', stones], message: 'The stones check is for words only' });
    }
    // Finding 6: the library filters by tag for words only, so a tag on any other rule would be ignored.
    if (rule.filter.tag !== undefined && rule.assetType !== 'word') {
      ctx.addIssue({ code: 'custom', path: ['filter', 'tag'], message: 'A tag filter is for words only' });
    }
    // N5: at most one of each check, so two lists that mean the same compare the same.
    rule.validations.forEach((validation, index) => {
      if (rule.validations.findIndex((other) => other.type === validation.type) !== index) {
        ctx.addIssue({ code: 'custom', path: ['validations', index], message: `The ${validation.type} check is used more than once` });
      }
    });
  });

export const rulesSchema = z.array(ruleSchema).max(100);

/** The parsed rule, without the optional fields it left out ("every item must pass" is left out when false). */
const toRule = ({ filter, allMustPass, ...rule }: z.infer<typeof ruleSchema>): Rule => ({
  ...rule,
  ...(allMustPass === true ? { allMustPass } : {}),
  filter: {
    ...(filter.tag === undefined ? {} : { tag: filter.tag }),
    ...(filter.usedBy === undefined ? {} : { usedBy: filter.usedBy }),
  },
});

export const toRules = (rules: z.infer<typeof rulesSchema>): Rule[] => rules.map(toRule);

/**
 * Saving a list. `baseRevision` is the latest version the editor started from (null for a list's first version):
 * when another version was saved since, the save is refused (D3). PIN: optional here, so a save without it always
 * goes through.
 */
export const saveBodySchema = z
  .object({
    note: z.string().trim().max(2000).default(''),
    rules: rulesSchema,
    baseRevision: z.number().int().min(1).nullable().optional(),
  })
  .strict();

export const dryRunBodySchema = z
  .object({ language: z.string().trim().min(1, 'Language is required').max(64), rules: rulesSchema })
  .strict();

/**
 * The `asset-requirements.json` file (D4), in an engine or book ZIP or imported by hand. PIN D10/A12: its format is
 * the developer spec's to define (CLT-131); this is the POC's.
 */
export const fileSchema = z.object({
  formatVersion: z.literal(1),
  note: z.string().trim().max(2000).default(''),
  rules: rulesSchema,
});

/** Parses a requirements file; throws a ZodError when it doesn't fit. */
export const parseRequirementsFile = (raw: unknown): { note: string; rules: Rule[] } => {
  const { note, rules } = fileSchema.parse(raw);
  return { note, rules: toRules(rules) };
};
