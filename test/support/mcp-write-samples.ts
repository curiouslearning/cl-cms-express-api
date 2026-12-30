import { FTM_APP_ID, ftmDefinitionFixture, ftmEnglishStarterFixture, ftmSchemaFixture } from '@/features/apps';

/**
 * One valid call per write tool, in an order that satisfies their dependencies, for scenarios that run every registered
 * write tool (spec 021, T027). A new write tool adds its sample here; the authorization scenario fails, naming it, until
 * it does. `$name` in an input is the value remembered from an earlier result field (`remember`).
 */
export interface WriteSample {
  tool: string;
  input: Record<string, unknown>;
  /** Remembers `field` (a dotted path of the result) as `name` for later samples. */
  remember?: { name: string; field: string };
  /** A bulk apply: the call is preceded by a dry run and carries its `planHash` as `expectedPlanHash`. */
  dryRunFirst?: boolean;
}

/** Bytes that pass the audio and image checks: an MPEG header and a PNG header, base64. */
const MPEG = Buffer.concat([Buffer.from([0x49, 0x44, 0x33, 0x04, 0, 0, 0, 0, 0, 0, 0, 0]), Buffer.alloc(52, 7)]).toString('base64');
const PNG = Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0, 0, 0]), Buffer.alloc(52, 7)]).toString('base64');

export const WRITE_SAMPLES: readonly WriteSample[] = [
  { tool: 'library_add_review', input: { key: 'en.grapheme.a', state: 'aiChecked' } },
  { tool: 'library_create_asset', input: { type: 'syllable', language: 'en', text: 'ba' }, remember: { name: 'syllable', field: 'id' } },
  { tool: 'library_update_asset', input: { id: '$syllable', text: 'bo' } },
  { tool: 'library_add_grapheme_sound', input: { key: 'en.grapheme.a', phoneme: 'b' }, remember: { name: 'sound', field: 'id' } },
  { tool: 'library_update_grapheme_sound', input: { key: 'en.grapheme.a', soundId: '$sound', sortOrder: 5 } },
  { tool: 'library_remove_grapheme_sound', input: { key: 'en.grapheme.a', soundId: '$sound' } },
  { tool: 'library_set_audio', input: { key: 'en.syllable.ba', mimeType: 'audio/mpeg', dataBase64: MPEG } },
  { tool: 'library_remove_audio', input: { key: 'en.syllable.ba' } },
  { tool: 'library_set_image', input: { key: 'en.grapheme.a', mimeType: 'image/png', dataBase64: PNG } },
  { tool: 'library_remove_image', input: { key: 'en.grapheme.a' } },
  { tool: 'library_upsert_assets', input: { language: 'en', type: 'syllable', dryRun: false, items: [{ text: 'be' }] }, dryRunFirst: true },
  { tool: 'library_create_snapshot', input: { language: 'en' } },
  { tool: 'library_delete_asset', input: { id: '$syllable' } },
  // Before the samples that change the library (Git Issue #62): a review of its first letter.
  { tool: 'review_assignments_create', input: { language: 'en', selection: { type: 'grapheme', from: 1, to: 1 }, checklist: 'text', reviewerEmail: 'editor@curiouslearning.org', dueOn: '2099-01-15' } },
  // A language of its own, so the library samples above are not affected (spec 022).
  { tool: 'languages_create', input: { code: 'mcp-sample', displayName: 'MCP sample' } },
  { tool: 'languages_update', input: { code: 'mcp-sample', description: 'Created by the authorization scenario' } },
  // Seeding needs a draft, so it runs before the status change; the samples create no English words, so the language
  // stays empty and can be deleted last.
  { tool: 'languages_seed_from_template', input: { code: 'mcp-sample' } },
  { tool: 'languages_change_status', input: { code: 'mcp-sample', status: 'active' } },
  { tool: 'languages_delete', input: { code: 'mcp-sample' } },
  // The engine tools (CLT-159). Slugs are permanent, so these reserve slugs of their own.
  { tool: 'engines_update', input: { slug: 'ftm', cacheable: true } },
  { tool: 'engine_slugs_create', input: { slug: 'mcp-sample-engine', confirmed: true } },
  { tool: 'core_slugs_create', input: { engineSlug: 'crwp', slug: 'mcp-sample-book', confirmed: true } },
  { tool: 'content_items_update_notes', input: { id: 'c0000000-0000-4000-8000-000000000006', versionNotes: 'Notes from the authorization scenario' } },
  // The gameplay data tools (CLT-158): a document of its own in FTM, so the seeded one is not changed.
  {
    tool: 'app_contents_create',
    input: { appId: FTM_APP_ID, name: 'MCP sample', language: 'en', data: ftmEnglishStarterFixture() },
    remember: { name: 'appContent', field: 'id' },
  },
  { tool: 'app_contents_update', input: { appId: FTM_APP_ID, contentId: '$appContent', path: '/title', value: 'MCP sample' } },
  { tool: 'app_contents_prepare_version', input: { appId: FTM_APP_ID, contentId: '$appContent', schemaRevision: 1 } },
  // A token's document has only a draft until a person accepts it (Git Issue #120), so there is no live version to
  // re-resolve: the seeded document is re-resolved, which leaves a draft and changes nothing the game is served.
  { tool: 'app_contents_resolve', input: { appId: FTM_APP_ID, contentId: '50000000-0000-4000-8000-000000000001' } },
  { tool: 'app_contents_copy_to_language', input: { appId: FTM_APP_ID, contentId: '50000000-0000-4000-8000-000000000001', language: 'fr', dryRun: true } },
  { tool: 'app_contents_delete', input: { appId: FTM_APP_ID, contentId: '$appContent' } },
  // The language app tools (CLT-236): the cat book in English, so FTM's seeded title and order are not changed.
  { tool: 'language_apps_set_state', input: { language: 'en', appKey: 'crwp:the-cat', state: 'off' } },
  { tool: 'language_apps_set_title', input: { language: 'en', appKey: 'crwp:the-cat', title: 'MCP sample' } },
  { tool: 'language_apps_set_order', input: { language: 'en', appKeys: ['crwp:the-cat', 'ftm'] } },
  { tool: 'language_apps_reset', input: { language: 'en', appKey: 'crwp:the-cat' } },
  // The admin tools (Git Issue #113): an app of their own, so the seeded FTM app is not changed.
  { tool: 'apps_create', input: { name: 'MCP sample app', url: 'https://games.example.org/mcp-sample' }, remember: { name: 'adminApp', field: 'id' } },
  { tool: 'apps_update', input: { appId: '$adminApp', engineSlug: 'crwp' } },
  { tool: 'apps_check_schema', input: { appId: '$adminApp', definition: ftmDefinitionFixture() } },
  { tool: 'apps_import_schema', input: { appId: '$adminApp', from: 'upload', schema: ftmSchemaFixture() } },
  // A token saves no first version, which is active at once (Git Issue #83): FTM's own definition again saves nothing.
  { tool: 'apps_save_schema_version', input: { appId: FTM_APP_ID, definition: ftmDefinitionFixture(), baseRevision: 1 } },
  { tool: 'apps_delete', input: { appId: '$adminApp' } },
  // A book's lists, so the engines' own lists (ftm's draft, crwp's none) are not changed.
  { tool: 'requirements_dry_run', input: { engineSlug: 'crwp', coreSlug: 'the-cat', language: 'en', rules: [] } },
  { tool: 'requirements_save', input: { engineSlug: 'crwp', coreSlug: 'the-cat', note: 'MCP sample', rules: [] } },
  { tool: 'requirements_import', input: { engineSlug: 'crwp', coreSlug: 'the-cat', file: { formatVersion: 1, rules: [] } } },
  { tool: 'requirements_activate', input: { engineSlug: 'crwp', coreSlug: 'the-cat', revision: 1 } },
];
export const SAMPLE_UPLOADS: readonly string[] = [MPEG, PNG];
