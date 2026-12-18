import { z } from 'zod';
import { TYPED_TEXT } from '@/features/mcp';
import { languageCodeParamsSchema } from '@/features/languages';
import { PACK_KINDS } from '@/features/v2-format';
import { ROLES } from '@/shared/auth/auth';

// Spec 085 (issue #85): the publish status tool's input and output. The output is what GET /api/revisions/live and
// GET /api/revisions/preview answer, with people as ids and roles (never emails) and each live language listed.

/** Git Issue #85 review: every list of the answer is capped (PRD R-38: results are size-limited). */
export const STATUS_DEFAULT_ITEMS = 50;
export const STATUS_MAX_ITEMS = 200;

const total = (list: string): z.ZodNumber => z.number().describe(`How many entries ${list} has in all.`);
const truncated = (list: string, total: string): z.ZodBoolean => z.boolean().describe(`True when ${list} names fewer entries than ${total}.`);

export const statusInput = z
  .object({
    language: languageCodeParamsSchema.shape.code
      .optional()
      .describe(
        'Only this language (its code, as languages_list gives it; trimmed and lower-cased): its entry in languages, its pending changes and its problems. pending.summary, pending.anythingToPublish and pending.comparedTo stay about the whole Publish. Leave it out for every language.',
      ),
    maxItems: z
      .number()
      .int()
      .min(1)
      .max(STATUS_MAX_ITEMS)
      .default(STATUS_DEFAULT_ITEMS)
      .describe(
        `At most this many entries in each list (live.warnings, languages, each language's appIds, pending.changes, each change's apps and order, pending.problems): 1 to ${String(STATUS_MAX_ITEMS)}, default ${String(STATUS_DEFAULT_ITEMS)}. Each capped list has a ...Total count and a ...Truncated flag.`,
      ),
  })
  .strict();

const person = z
  .object({
    userId: z.string().describe('The CMS user id.'),
    role: z.enum(ROLES).describe('Their role now: admin, user (an editor) or contributor.'),
    active: z.boolean().describe('False once they were removed from the CMS.'),
  })
  .nullable();

const summary = z.object({ languageCount: z.number(), appCount: z.number() });

const live = z
  .object({
    number: z
      .number()
      .describe(
        'The live revision: the last successful Publish or rollback. A later failed attempt may have left newer language files in the bucket, so a fresh install can see newer content than this revision.',
      ),
    startedAt: z.string(),
    finishedAt: z.string().nullable().describe('When it was published (ISO time).'),
    publishedBy: person.describe('Who published it, as user id and role (never the email); null when the CMS has no such user.'),
    rollbackOf: z.number().nullable().describe('The revision a rollback put back; null for a Publish.'),
    summary: summary.nullable(),
    warnings: z
      .array(z.object({ code: z.string(), message: z.string(), langCode: z.string().optional() }))
      .describe("The live revision's warnings (at most maxItems)."),
    warningsTotal: total('warnings'),
    warningsTruncated: truncated('warnings', 'warningsTotal'),
  })
  .nullable()
  .describe('The live revision; null before the first Publish.');

const running = z
  .object({
    number: z.number(),
    startedAt: z.string(),
    releasesAt: z.string().describe('When the 10-minute rule frees the slot if it never finishes.'),
    startedBy: person.describe('Who started it, as user id and role (never the email).'),
  })
  .nullable()
  .describe('A Publish or rollback that is running now; null when none is.');

const change = z.enum(['added', 'dropped', 'changed']);

const language = z.object({
  langCode: z.string(),
  live: z
    .object({
      revision: z.number().describe("The live revision, which wrote this language's file."),
      appIds: z.array(z.string()).describe('The apps devices get for the language now, in their order (at most maxItems).'),
      appIdsTotal: total('appIds'),
      appIdsTruncated: truncated('appIds', 'appIdsTotal'),
    })
    .nullable()
    .describe('Null when the language is not live (the next Publish would add it, or it is a known language with nothing pending).'),
  pendingChange: change
    .nullable()
    .describe('What the next Publish would do to the language (details in pending.changes); null when nothing would change, or when the preview failed (pendingError is set).'),
});

const packSide = z.object({ id: z.string(), version: z.number().nullable() }).nullable();

const appChange = z.object({
  appId: z.string(),
  title: z.string().describe(`The title app users get (the old one for a dropped app). ${TYPED_TEXT}`),
  change,
  titleChange: z.object({ from: z.string(), to: z.string() }).nullable().describe(`A title change. ${TYPED_TEXT}`),
  packs: z.array(z.object({ kind: z.enum(PACK_KINDS), from: packSide, to: packSide })).describe('Pack versions that change.'),
  fields: z.array(z.string()).describe('Other app fields that change (engine, book, url, orientation, userType, cacheable, icon).'),
});

const languageChange = z.object({
  langCode: z.string(),
  change,
  reason: z.enum(['not-active', 'no-visible-apps', 'deleted', 'manifest-in-development']).nullable().describe('Why a dropped language leaves the index.'),
  fields: z.array(z.string()).describe('Language fields that change (name, nativeName, englishName, script, direction, assets).'),
  apps: z.array(appChange).describe('Added, dropped and changed apps (at most maxItems).'),
  appsTotal: total('apps'),
  appsTruncated: truncated('apps', 'appsTotal'),
  order: z
    .object({ from: z.array(z.string()), to: z.array(z.string()) })
    .nullable()
    .describe('The old and new app order when it changed, each side at most maxItems app ids.'),
  orderTruncated: z.boolean().describe('True when a side of order was cut to maxItems.'),
});

/** #121 FR-026: the preview's rollback warning, its apps capped like every other list. */
const rollbackWarning = z
  .object({
    code: z.literal('REPUBLISHES_CURRENT_PINS'),
    liveRevision: z.number(),
    rollbackOf: z.number(),
    message: z.string(),
    apps: z
      .array(
        z.object({
          langCode: z.string(),
          appId: z.string(),
          title: z.string().describe(TYPED_TEXT),
          packs: z.array(z.object({ kind: z.enum(PACK_KINDS), live: packSide, pinned: packSide.unwrap() })),
        }),
      )
      .describe('Each app whose pinned packs differ from the live files, with the live and the pinned pack (at most maxItems).'),
    appsTotal: total('apps'),
    appsTruncated: truncated('apps', 'appsTotal'),
  })
  .optional()
  .describe(
    "Only when the live revision is a rollback and some app's pinned versions differ from the live files: publishing now sends the manifests' current pins again. It informs; it never stops a Publish. With language: that language's apps only, left out when none.",
  );

const pending = z
  .object({
    comparedTo: z
      .object({ number: z.number(), rollbackOf: z.number().nullable() })
      .nullable()
      .describe('The live revision the preview compares against; null before the first Publish. Not filtered by language.'),
    summary: summary.describe('What a Publish now would publish, for every language even when language is given.'),
    anythingToPublish: z
      .boolean()
      .describe('At least one language would be published and something changed, in any language even when language is given.'),
    changes: z.array(languageChange).describe('Per language: added, dropped or changed, with its app changes (at most maxItems).'),
    changesTotal: total('changes'),
    changesTruncated: truncated('changes', 'changesTotal'),
    problems: z
      .array(z.object({ langCode: z.string(), appId: z.string(), problem: z.object({ code: z.string() }).catchall(z.unknown()) }))
      .describe('Apps switched on in an active language that the next Publish would leave out, and why (at most maxItems).'),
    problemsTotal: total('problems'),
    problemsTruncated: truncated('problems', 'problemsTotal'),
    rollbackWarning,
  })
  .nullable()
  .describe('What the next Publish would change, as GET /api/revisions/preview answers it; null when the preview failed (pendingError).');

export const statusOutput = z.object({
  live,
  running,
  languages: z
    .array(language)
    .describe(
      'Every live language and every language the next Publish would add, by code (at most maxItems). With language: that language only, an entry with nulls when it is known but neither live nor pending.',
    ),
  languagesTotal: total('languages'),
  languagesTruncated: truncated('languages', 'languagesTotal'),
  pending,
  pendingError: z.object({ code: z.string(), message: z.string() }).nullable().describe('Why the preview failed; null when it worked.'),
});

export type StatusOutput = z.infer<typeof statusOutput>;
