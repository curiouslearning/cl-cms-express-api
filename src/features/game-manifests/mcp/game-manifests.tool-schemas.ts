import { z } from 'zod';
import { TYPED_TEXT } from '@/features/mcp';
import { languageCodeParamsSchema } from '@/features/languages';
import { ORIENTATIONS, USER_TYPES } from '@/features/v2-format';
import { GAME_MANIFEST_PURPOSES, GAME_MANIFEST_STATES } from '../game-manifests.types';

export const MAX_ITEMS = 200;
export const DEFAULT_ITEMS = 50;

const language = languageCodeParamsSchema.shape.code.describe(
  'The language code, as languages_list gives it (lowercase letters, digits and hyphens, e.g. "en"). Trimmed and lower-cased, as on REST.',
);

const maxItems = (lists: string) =>
  z
    .number()
    .int()
    .min(1)
    .max(MAX_ITEMS)
    .default(DEFAULT_ITEMS)
    .describe(`At most this many entries in ${lists}: 1 to ${String(MAX_ITEMS)}, default ${String(DEFAULT_ITEMS)}. Each capped list has a ...Total count and a ...Truncated flag.`);

export const listInput = z
  .object({
    language: language.optional().describe('Only the manifests of this language (its code, as languages_list gives it).'),
    purpose: z.enum(GAME_MANIFEST_PURPOSES).optional().describe('Only manifests of this purpose: language (the one each language has), study, pilot or other.'),
    state: z.enum(GAME_MANIFEST_STATES).optional().describe('Only manifests in this state: development, qa or production.'),
    maxItems: maxItems('items'),
  })
  .strict();

export const getInput = z
  .object({
    id: z.uuid().optional().describe('The manifest id, as game_manifests_list gives it. Give id or language, not both.'),
    language: language.optional().describe("A language code: reads that language's language manifest. Give id or language, not both."),
    includeChecks: z.boolean().default(false).describe("True adds each game's asset check against the language library (slower)."),
    maxItems: maxItems('entries and available'),
  })
  .strict();

const person = z
  .object({ userId: z.string(), role: z.string(), active: z.boolean() })
  .nullable()
  .describe('The CMS user, as users_list shows them; null for the CMS itself ("system": the start-up step and a new language make language manifests).');

const summaryShape = {
  id: z.string(),
  purpose: z.enum(GAME_MANIFEST_PURPOSES).describe('language: what the language publishes; study, pilot, other: lists kept for studies and pilots.'),
  state: z
    .enum(GAME_MANIFEST_STATES)
    .describe('development: being worked on; qa: promoted, frozen and readable by a QA build of the parent app; production: published to the apps (only Publish, by a person, moves a manifest there).'),
  langCode: z.string(),
  name: z.string().describe(`The manifest's name. ${TYPED_TEXT}`),
  description: z.string().describe(TYPED_TEXT),
  version: z.number().describe('Raised by one by every change.'),
  entryCount: z.number(),
  visibleCount: z.number().describe('Games that are on and have no problem.'),
  problemCount: z.number().describe('Games with at least one problem.'),
  createdAt: z.string(),
  createdBy: person,
  updatedAt: z.string(),
  updatedBy: person,
};

const summary = z.object(summaryShape);

const version = z.object({ id: z.string().describe('A content item id, as content_items_get takes it.'), version: z.number() });

const entry = z.object({
  appKey: z.string(),
  appId: z.string(),
  engine: z.string(),
  book: z.string().nullable(),
  position: z.number(),
  title: z.string().describe(`The title learners see. ${TYPED_TEXT}`),
  defaultTitle: z.string(),
  isDefaultTitle: z.boolean(),
  enabled: z.boolean().describe('False: the game is off (kept in place, not shipped).'),
  packs: z
    .array(
      z.object({
        kind: z.enum(['engine', 'core', 'lang']),
        pinned: version.extend({ ready: z.boolean() }).nullable().describe('The version this manifest ships; null when none is pinned or it is gone.'),
        newest: version.nullable().describe('The newest version of the part.'),
        newerAvailable: z.boolean(),
      }),
    )
    .describe('Engine, book (book games only) and language.'),
  icon: z.object({ path: z.string(), size: z.number(), sha256: z.string() }).nullable(),
  engineSettings: z
    .object({
      orientation: z.enum(ORIENTATIONS),
      userType: z.enum(USER_TYPES).nullable(),
      cacheable: z.boolean(),
      urlTemplate: z.string(),
      url: z.string().nullable(),
    })
    .nullable()
    .describe('The engine settings; null when the engine record is missing.'),
  problems: z.array(z.object({ code: z.string() }).catchall(z.unknown())).describe('Why the game would not ship; pinned-version-missing when a pinned version is gone.'),
  visible: z.boolean().describe('On and no problem.'),
  check: z
    .object({ status: z.enum(['complete', 'warnings', 'blocking', 'no-requirements', 'check-failed']), message: z.string().nullable() })
    .optional()
    .describe('With includeChecks: the asset check. It informs only.'),
});

const available = z.object({
  appKey: z.string(),
  engine: z.string(),
  book: z.string().nullable(),
  defaultTitle: z.string(),
  newest: z.array(z.object({ kind: z.enum(['engine', 'core', 'lang']), id: z.string(), version: z.number() })).describe('What adding the game would pin.'),
});

export const listOutput = z.object({
  items: z.array(summary).describe('By language, its language manifest first, then by name (at most maxItems).'),
  total: z.number(),
  truncated: z.boolean().describe('True when items names fewer manifests than total.'),
});

export const getOutput = z.object({
  ...summaryShape,
  entries: z.array(entry).describe('The games in position order (at most maxItems).'),
  entriesTotal: z.number(),
  entriesTruncated: z.boolean(),
  available: z.array(available).describe('Games with a ready language pack in the language that the manifest does not list (at most maxItems).'),
  availableTotal: z.number(),
  availableTruncated: z.boolean(),
});
