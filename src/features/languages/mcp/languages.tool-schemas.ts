import { z } from 'zod';
import { LANGUAGE_DIRECTIONS, LANGUAGE_SCRIPTS, languageStatus } from '../languages.status';
import { createLanguageSchema, languageCodeSchema, updateLanguageSchema } from '../languages.validation';

/** "draft (In setup), active (Active), retired (Retired)": the machine's states with their labels. */
const statusNames = languageStatus
  .describe()
  .states.map(({ value, label }) => `${value} (${label})`)
  .join(', ');

const code = languageCodeSchema.describe(
  'The language code, as languages_list gives it (lowercase letters, digits and hyphens, e.g. "sw" or "haitian-creole").',
);

/** One language, as `GET /api/languages/:code` answers it. */
export const languageOutputSchema = z.object({
  code: z.string().describe('The language code: what every other tool takes as "language" or "code". It never changes.'),
  tagId: z.string(),
  displayName: z.string(),
  displayNameNative: z.string(),
  languageInEnglishName: z.string(),
  description: z.string(),
  createdAt: z.string(),
  games: z.number().describe('How many games have a language pack in this language.'),
  gamesInProduction: z.number().describe('Old field, removed in a later release: use "games".'),
  gamesInDevelopment: z.number().describe('Old field, removed in a later release: use "games".'),
  status: languageStatus.schema.describe(
    `The language's status: ${statusNames}. A draft is still being set up, an active language is in use, a retired one is hidden from pickers and new manifests.`,
  ),
  allowedTransitions: z.array(languageStatus.schema).describe('The statuses this language may move to now (languages_change_status).'),
  script: z.enum(LANGUAGE_SCRIPTS).describe('The writing system.'),
  direction: z
    .enum(LANGUAGE_DIRECTIONS)
    .describe('Text direction: "ltr" or "rtl". For "rtl" scripts keep word segments in reading order, never reversed.'),
  counts: z
    .object({ graphemes: z.number(), phonemes: z.number(), words: z.number(), sentences: z.number() })
    .describe('Completeness: the live rows of the language library.'),
});

export const listLanguagesInput = z
  .object({
    status: z
      .array(languageStatus.schema)
      .min(1)
      .optional()
      .describe(`Only languages in these statuses (${statusNames}). Leave it out for every language.`),
  })
  .strict();

export const languageCodeInput = z.object({ code }).strict();

/** The REST create body (strict: `status` is refused) plus the option to seed in the same call. */
export const createLanguageInput = createLanguageSchema
  .extend({
    code: code.describe('The new language code: lowercase letters, digits and hyphens. It can never be changed later.'),
    seedFromTemplate: z
      .boolean()
      .default(false)
      .describe('Also copy the English template words and sentences into the new language (default false).'),
  })
  .strict();

/** The REST update body (strict: `status` and a new `code` are refused) plus the code of the language to change. */
export const updateLanguageInput = updateLanguageSchema.extend({ code }).strict();

export const seededSchema = z.object({
  words: z.number().describe('Words this call created.'),
  sentences: z.number().describe('Sentences this call created.'),
});
