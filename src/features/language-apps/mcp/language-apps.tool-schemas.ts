import { z } from 'zod';
import { TYPED_TEXT } from '@/features/mcp';
import { languageCodeParamsSchema } from '@/features/languages';
import { ORIENTATIONS, PACK_KINDS, USER_TYPES } from '@/features/v2-format';
import { APP_STATES } from '../language-apps.types';
import { appKeySchema, setAppOrderSchema, setAppStateSchema, setAppTitleSchema } from '../language-apps.validation';

// The inputs are REST's own schemas (spec 039 research R2), so a refused input carries REST's issue messages.

const language = languageCodeParamsSchema.shape.code.describe(
  'The language code, as languages_list gives it (lowercase letters, digits and hyphens, e.g. "en" or "haitian-creole"). Trimmed and lower-cased, as on REST.',
);

const appKey = appKeySchema.describe(
  'The language app: "<engine>" (e.g. "ftm") or "<engine>:<book>" (e.g. "crwp:the-cat"), as language_apps_list gives it in "appKey".',
);

export const languageInput = z.object({ language }).strict();

export const appInput = z.object({ language, appKey }).strict();

export const setStateInput = appInput
  .extend({
    state: setAppStateSchema.shape.state.describe(
      '"on" (published when nothing blocks it), "off" (kept in the list, not published) or "removed" (out of the language manifest: stays in the list, not visible and not published; its title goes with it; left out of language_apps_set_order; set it back to "on" to add it again at the end, with its default title).',
    ),
  })
  .strict();

export const setTitleInput = appInput
  .extend({
    title: setAppTitleSchema.shape.title.describe(
      'The title learners see, at most 200 characters once trimmed. null, "" or blank clears the saved title: the default title comes back.',
    ),
  })
  .strict();

export const setOrderInput = z
  .object({
    language,
    appKeys: setAppOrderSchema.shape.appKeys.describe(
      'Every app of the language that is not removed, each exactly once, in the new order (first = first on the device). Take the keys from language_apps_list.',
    ),
  })
  .strict();

const packSchema = z.object({
  kind: z.enum(PACK_KINDS).describe('engine, core (a book) or lang.'),
  id: z.string().describe('The pack version\'s id (a content item id, as content_items_get takes it).'),
  version: z.number().describe('Its version number.'),
  size: z.number().nullable().describe('Bytes of its public files; null while it has none.'),
  newest: z
    .object({ id: z.string(), version: z.number() })
    .optional()
    .describe('The newest version of this part. When it is not this pack, a newer upload exists and ships only once a person moves the pin.'),
});

const appSchema = z.object({
  appKey: z.string().describe('What the other language_apps tools take as "appKey".'),
  appId: z.string().describe('The app id devices see.'),
  engineSlug: z.string(),
  bookSlug: z.string().nullable(),
  state: z.enum(APP_STATES).describe('on, off or removed (on devices off and removed are the same: not published).'),
  title: z.string().describe(`The title learners see: the saved title, else the default. ${TYPED_TEXT}`),
  defaultTitle: z.string().describe(`The title without a saved one. ${TYPED_TEXT}`),
  isDefaultTitle: z.boolean().describe('True when no title is saved.'),
  order: z.number().nullable().describe('The saved position (1 = first), or null: then it follows the ordered apps.'),
  packs: z.array(packSchema).describe('The pack versions the language manifest pins, what the next Publish would ship: engine, core (book apps), language.'),
  icon: z.object({ path: z.string(), size: z.number(), sha256: z.string() }).nullable().describe('The language pack\'s icon.'),
  engine: z
    .object({
      orientation: z.enum(ORIENTATIONS),
      userType: z.enum(USER_TYPES).nullable(),
      cacheable: z.boolean(),
      urlTemplate: z.string(),
      url: z.string().nullable(),
    })
    .nullable()
    .describe('The engine settings; null when the engine record is missing.'),
  problems: z
    .array(z.object({ code: z.string() }).catchall(z.unknown()))
    .describe('Why the app cannot be published (missing-runtime, invalid-engine-settings, missing-book-pack, missing-icon, pack-not-ready, or a later code); empty when nothing blocks it.'),
  visible: z.boolean().describe('True when the next Publish shows the app: state on and no problems.'),
});

/** A language's app list, as `GET /api/languages/:code/apps` answers it (spec 029). */
export const languageAppListSchema = z.object({
  langCode: z.string(),
  apps: z.array(appSchema).describe('The language\'s apps, saved order first.'),
  visibleCount: z.number().describe('How many apps the next Publish shows.'),
  manifest: z
    .object({ id: z.string(), version: z.number(), state: z.enum(['development', 'qa', 'production']) })
    .nullable()
    .optional()
    .describe(
      'The language manifest the list is built from (game_manifests_get), its version and its state; null when the language has none. A language whose manifest is in development is not published.',
    ),
});
