import { z } from 'zod';
import { languageCodeParamsSchema } from '@/features/languages';
import { RECORDED_TYPES } from '@/features/library';
import { TYPED_TEXT } from '@/features/mcp';
import { worklistQuerySchema } from '../recording-worklist.validation';

/** REST's query with real numbers for `limit` (a smaller page: each item is long for an AI client) and `offset`, and the language. */
export const recordingWorklistInput = z
  .object({
    language: languageCodeParamsSchema.shape.code.describe('The language code, as languages_list gives it (any case).'),
    type: worklistQuerySchema.shape.type.describe('Only this type; every type when left out.'),
    neededBy: worklistQuerySchema.shape.neededBy.describe('"any" for the items some game needs, or the appId of one of the games in the answer.'),
    limit: z.number().int().min(1).max(100).default(50).describe('Page size, 1 to 100 (default 50).'),
    offset: z.number().int().min(0).default(0).describe('Items to skip (default 0).'),
  })
  .strict();

/** As `GET /api/languages/{code}/worklist` answers it (recording-worklist.types.ts). */
export const recordingWorklistOutput = z.object({
  languageCode: z.string(),
  counts: z
    .object({ grapheme: z.number(), syllable: z.number(), word: z.number(), sentence: z.number() })
    .describe('Items per type in the whole worklist, whatever the filter.'),
  games: z
    .array(
      z.object({
        appId: z.string(),
        title: z.string().describe(TYPED_TEXT),
        status: z.enum(['complete', 'warnings', 'blocking', 'no-requirements', 'check-failed']).describe("The game's requirements check in this language."),
        message: z.string().nullable().describe('Why the check could not run; null otherwise.'),
        short: z.number().describe('How many more items its rules ask for that pass their checks (recorded, and right in every other way); 0 when every rule is met. An upper bound when rules overlap.'),
        toRecord: z.number().describe('Items of the whole worklist this game needs recorded. An upper bound when letters share a sound: one recording can be enough for a rule about phonemes.'),
        notInLibrary: z.number().describe('How many items its rules ask for beyond the library items that match them (type and filter), summed over the rules. An upper bound: one new item can count for several rules. toCreate says what to create, which can be fewer (it leaves out phonemes and items an app must already use) or more (it replaces texts too long for a rule). requirements_list_missing names the rules.'),
      }),
    )
    .describe('The games switched on in the language.'),
  toCreate: z
    .array(
      z.object({
        type: z.enum(RECORDED_TYPES),
        upTo: z.number().describe('How many new items at most; one can count for several lines.'),
        tag: z.string().nullable().describe(`The tag a word needs to count; null when any item of the type does. ${TYPED_TEXT}`),
        maxTextLength: z.number().nullable().describe('The longest text, in characters as a reader sees them; null without a limit.'),
        neededBy: z.array(z.object({ appId: z.string(), title: z.string().describe(TYPED_TEXT) })).describe('The games that ask for them.'),
      }),
    )
    .describe('Items games ask for that the library does not have, narrowed by type and neededBy, whatever the page. Not library items: no id, no text, and nothing stored; which ones to add is for a person to say. A rule about phonemes, or about items an app already uses, is only counted (notInLibrary). An item whose text is over a blocking longest text of the rule does not count as in the library here, unless every matching item must pass, when it has to be shortened.'),
  items: z.array(
    z.object({
      id: z.string(),
      key: z.string(),
      type: z.enum(RECORDED_TYPES),
      text: z.string().describe(TYPED_TEXT),
      gloss: z.string().nullable().describe(TYPED_TEXT),
      pronunciation: z.string().nullable(),
      neededBy: z.array(z.object({ appId: z.string(), title: z.string().describe(TYPED_TEXT) })).describe('The games that need this item recorded: a rule of theirs is short of items and fails this one for its recording. A rule already met, or one that only warns about a missing recording, needs none, nor does an item whose text is too long for the rule.'),
      pendingDraft: z
        .boolean()
        .nullable()
        .describe("True when a recording sent for this item waits for a person's review: do not send another for it. Null for a letter: each of its sounds says so. A picture waiting for review does not count."),
      sounds: z
        .array(z.object({ id: z.string(), phoneme: z.object({ id: z.string(), label: z.string(), ipa: z.string().nullable() }), pendingDraft: z.boolean().describe('True when a recording sent for this sound waits for review: do not send another for this sound; the other sounds still need theirs.') }))
        .nullable()
        .describe("A letter's unrecorded sounds, each one recording; null for every other type."),
    }),
  ),
  total: z.number().describe('Items that match the filter.'),
  limit: z.number(),
  offset: z.number(),
});
