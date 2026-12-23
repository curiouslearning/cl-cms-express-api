import { z } from 'zod';
import { TYPED_TEXT } from '@/features/mcp';
import { isJsonPointer } from '@/shared/json-pointer';
import { REFERENCE_KINDS } from '../apps.definition';
import {
  contentListQuerySchema,
  contentParamsSchema,
  contentVersionParamsSchema,
  createContentSchema,
  createLanguageVersionSchema,
  idParamsSchema,
  prepareContentVersionSchema,
  resolveContentSchema,
} from '../apps.validation';

/**
 * PIN P8: these tools are about schema apps (gameplay data), not the Manifest v2 language apps of the language-apps
 * feature (`ftm::spanish`, CLT-236). Every description says so.
 */
export const NOT_A_LANGUAGE_APP = 'A schema app is a game whose gameplay data the CMS checks against a JSON Schema; it is not a Manifest v2 language app (ids like "ftm::spanish").';

/**
 * PIN P1 (CLT-226): a write for the active revision changes what the public URL serves straight away, as the same
 * write through REST does. The write tools say so.
 */
/** Git Issue #120: what a token writes to gameplay data is a draft; only a person signed in to the CMS makes it live. */
export const LANDS_AS_DRAFT =
  'The new version is a pending draft (version.draftStatus "pending"): the game is not served it, and publicUrl keeps serving the live version until a person signed in to the CMS accepts the draft (or discards it); no tool can accept one. A newer draft for the same revision supersedes the earlier one. Read the draft with app_contents_get and draft true.';

const appId = idParamsSchema.shape.id.describe('The schema app\'s id (a UUID), as apps_list gives it.');
const contentId = contentParamsSchema.shape.contentId.describe('The gameplay data document\'s id (a UUID), as app_contents_list gives it.');

const schemaRevision = z
  .number()
  .int()
  .min(1)
  .describe('A schema revision (1, 2, ...): show the document\'s live version for that revision. Leave it out for the version the game is served.');

/** A JSON pointer (RFC 6901), checked by the shared helper; each tool describes what it points at. */
const pointer = z
  .string()
  .max(2048)
  .refine(isJsonPointer, {
    message: 'path must be a JSON pointer: "" for the whole document, else "/" and keys or indices separated by "/" (write "~1" for a "/" and "~0" for a "~" inside a key), e.g. "/Levels/0"',
  });

/** PIN P2 (D16): one value of the document, by JSON pointer. */
const readPath = pointer.describe(
  'A JSON pointer (RFC 6901) to the part to read: "/Levels/0" is the first level, "/Levels/0/Puzzles" its puzzles. Leave it out (or "") for the whole document. Inside a key write "~1" for "/" and "~0" for "~". The outline of a truncated answer gives each child\'s pointer.',
);

// ---- Inputs --------------------------------------------------------------------------------------------------------

export const noInput = z.object({}).strict();

export const appIdInput = z.object({ appId }).strict();

/** REST's `?lang=`, named `language` (the server's rule). */
export const listContentsInput = z
  .object({
    appId,
    language: contentListQuerySchema.shape.lang.describe('Only the documents of this language code (e.g. "en"), matched exactly. Leave it out for every language.'),
  })
  .strict();

export const getContentInput = z
  .object({
    appId,
    contentId,
    schemaRevision: schemaRevision.optional(),
    path: readPath.optional(),
    draft: z
      .boolean()
      .optional()
      .describe('True: show the pending draft for the revision (the active one unless schemaRevision names another) instead; NOT_FOUND when it has none.'),
  })
  .strict();

export const contentIdsInput = z.object({ appId, contentId }).strict();

// The REST body's fields (apps.validation.ts), with `language` for `langCode`.
const name = createContentSchema.shape.name.describe('The document\'s name (at most 100 characters), unique per app and language.');
const language = createContentSchema.shape.langCode.describe('The document\'s language code, e.g. "en" (languages_list gives the codes).');
// REST's `jsonObject` is a custom check, which JSON Schema cannot describe (the registry refuses it); a record is the
// same rule: an object, never an array or null. Its content is checked by the service, as on REST.
const data = z
  .record(z.string(), z.unknown())
  .describe(
  'The whole document: a JSON object that matches the app\'s schema (apps_get_schema gives it as compiled). It is checked on save, and a document that does not match is refused with its first 50 problems listed (the message gives the total).',
);
const targetRevision = schemaRevision.describe('The schema revision to check the document against and to write the version for. Leave it out for the active one.');

/** `POST /api/apps/:id/contents`, plus the app. */
export const createContentInput = z
  .object({ appId, name, language, data, schemaRevision: targetRevision.optional() })
  .strict();

/**
 * `PATCH /api/apps/:id/contents/:contentId` (contract §8.3 "PATCH rules"), plus the ids, and `{ path, value }` in place
 * of `data` (D16, PIN P5). The REST body's own check is repeated here because a handler cannot refuse input itself.
 */
export const updateContentInput = z
  .object({
    appId,
    contentId,
    name: name.optional().describe('A new name: a rename alone writes no new version.'),
    language: language.optional().describe('Moves the document to another language code: a new version is written for it.'),
    data: data.optional().describe('The whole new document, which replaces the old one as a new version. Send data, or path and value, not both.'),
    path: pointer
      .optional()
      .describe(
        'Change one value instead of sending the whole document: a JSON pointer (RFC 6901) to a value that is already there, e.g. "/Levels/0/LevelMeta/LetterGroup". The tool reads the document as app_contents_get shows it (for schemaRevision when given), replaces that value with value, and saves the whole document as a new version, checked like any save. To add something, send the whole document as data.',
      ),
    value: z.unknown().optional().describe('With path: the new value there (any JSON value: an object, an array, a string, a number, true, false or null).'),
    schemaRevision: targetRevision.optional(),
    basedOnVersionId: contentVersionParamsSchema.shape.versionId
      .optional()
      .describe(
        'With data: the version your document was made from (app_contents_get gives it as version.id). It must be a version of this document; it is recorded, but not checked to be the newest: the later of two edits wins. Not with path, which records the version it changed.',
      ),
  })
  .strict()
  .superRefine((input, ctx) => {
    const issue = (key: string, message: string): void => {
      ctx.addIssue({ code: 'custom', path: [key], message });
    };
    if (input.path !== undefined) {
      if (input.path === '') issue('path', 'path "" would replace the whole document: send it as data instead');
      if (input.value === undefined) issue('value', 'value is needed with path (null is a value)');
      if (input.data !== undefined) issue('data', 'Send data, or path and value, not both');
      if (input.basedOnVersionId !== undefined) issue('basedOnVersionId', 'basedOnVersionId goes with data only: a path change records the version it changed');
    } else if (input.value !== undefined) {
      issue('path', 'value needs path: the JSON pointer of the value to replace');
    }
    const writesVersion = input.data !== undefined || input.path !== undefined || input.language !== undefined;
    if (!writesVersion && (input.schemaRevision !== undefined || input.basedOnVersionId !== undefined)) {
      issue('data', 'schemaRevision and basedOnVersionId need data (or path and value, or a language change)');
    }
  });

/** `POST …/versions/prepare` (contract §8.3.2), plus the ids and a `path` to read part of the prepared copy. */
export const prepareContentVersionInput = z
  .object({
    appId,
    contentId,
    schemaRevision: prepareContentVersionSchema.shape.schemaRevision.describe('The schema revision to prepare the document for (e.g. a new one an admin saved).'),
    fromVersionId: prepareContentVersionSchema.shape.fromVersionId.describe(
      'The version to copy (a version id of this document). Leave it out for the version app_contents_get shows.',
    ),
    path: readPath.optional(),
  })
  .strict();

/** `POST …/resolve` (contract §8.3.3), plus the ids. */
export const resolveContentInput = z
  .object({
    appId,
    contentId,
    schemaRevision: resolveContentSchema.shape.schemaRevision.describe('The revision whose live version is re-resolved. Leave it out for the active one.'),
  })
  .strict();

/** `POST …/language-version` (Git Issue #55), plus the ids; `language` is REST's `langCode`. */
export const createLanguageVersionInput = z
  .object({
    appId,
    contentId: contentId.describe('The source document\'s id (a UUID), as app_contents_list gives it: the document whose live version is copied.'),
    language: createLanguageVersionSchema.shape.langCode.describe(
      'The target language code, as languages_list gives it (case-sensitive); not the source document\'s own language.',
    ),
    name: createLanguageVersionSchema.shape.name.describe('The target document\'s name. Leave it out for the source document\'s name.'),
    schemaRevision: createLanguageVersionSchema.shape.schemaRevision.describe('The revision whose live version is copied. Leave it out for the active one.'),
    dryRun: createLanguageVersionSchema.shape.dryRun.describe('true: answer what would be filled and what is missing, and store nothing.'),
    choices: createLanguageVersionSchema.shape.choices.describe(
      'The target item for a source item ({ type, sourceId, targetId }), for every reference to it; it overrides the match. Use it for items the target library has under another key (for example a letter of another script).',
    ),
  })
  .strict();

// ---- Outputs: what the REST routes answer ----------------------------------------------------------------------------

/** One schema app, as `GET /api/apps` lists it. */
export const appSummaryOutputSchema = z.object({
  id: z.string().describe('The schema app\'s id: what the other apps_ and app_contents_ tools take as appId.'),
  name: z.string().describe(`The app's name. ${TYPED_TEXT}`),
  url: z.string().describe('Where the game is served.'),
  schemaVersion: z.string().describe('The version string of the active schema (e.g. "2.1.0").'),
  contentCount: z.number().describe('How many gameplay data documents the app has.'),
  createdAt: z.string(),
  updatedAt: z.string(),
  schemaRevision: z
    .number()
    .nullable()
    .describe('The active schema revision: the one documents are checked against when saved and the one the game is served. null while the app has no schema yet.'),
  latestSchemaRevision: z.number().nullable().describe('The newest schema revision (an admin may not have activated it yet).'),
  schemaStatus: z.enum(['current', 'needs-import']).describe('needs-import: the app\'s stored schema could not become a schema version; an admin must import it.'),
  engineSlug: z
    .string()
    .nullable()
    .describe('The game engine (e.g. "ftm") whose gameplay data schema this app holds; null when an admin has not linked it to an engine yet. An engine has at most one app.'),
});

/** A problem found when a schema was checked. */
export const problemOutputSchema = z.object({
  code: z.string(),
  severity: z.string(),
  message: z.string(),
  path: z.string().optional(),
  at: z.string().optional(),
  depth: z.number().optional(),
});

/** The active schema version, as `GET /api/apps/:id/schema` answers it. */
export const schemaVersionOutputSchema = z.object({
  id: z.string(),
  appId: z.string(),
  revision: z.number().describe('This schema version\'s revision (the app\'s schemaRevision).'),
  schemaVersion: z.string(),
  source: z.enum(['builder', 'import-upload', 'import-app-url', 'legacy']).describe('How the schema was made: in the CMS\'s schema builder, imported, or the legacy import.'),
  sourceUrl: z.string().nullable(),
  createdAt: z.string(),
  createdBy: z.string().describe('The email of the admin who saved it ("system" for the legacy import).'),
  contentCount: z.number().describe('Documents with a live version for this revision.'),
  missingContentCount: z.number().describe('Documents without one.'),
  active: z.boolean(),
  latest: z.boolean(),
  definition: z.record(z.string(), z.unknown()).describe('The CMS\'s own form of the schema (what its schema builder edits).'),
  compiled: z
    .record(z.string(), z.unknown())
    .describe('The JSON Schema every document\'s data is checked against when it is saved: build data from this one.'),
  publicSchema: z.record(z.string(), z.unknown()).describe('The schema of the document the game is served.'),
  warnings: z.array(problemOutputSchema).describe('Problems found when the schema was checked that do not stop it from being used.'),
  versionSuggestion: z.object({
    latest: z.string().nullable(),
    bump: z.string(),
    suggested: z.string(),
    breakingChanges: z.array(z.unknown()),
    additiveChanges: z.array(z.unknown()),
  }),
});

const liveContentVersionOutputSchema = z.object({
  id: z.string(),
  schemaRevision: z.number(),
  schemaVersion: z.string(),
  createdAt: z.string(),
  createdBy: z.string(),
  active: z.boolean().describe('Its revision is the active one: it is the version the game is served.'),
  schemaOutdated: z.boolean(),
  referencesOutdated: z.boolean(),
});

/** One document without its data, as `GET /api/apps/:id/contents` lists it. */
export const contentSummaryOutputSchema = z.object({
  id: z.string().describe('The document\'s id: what app_contents_get takes as contentId.'),
  appId: z.string(),
  name: z.string().describe(`The document's name, unique per app and language. ${TYPED_TEXT}`),
  langCode: z.string().describe('The document\'s language code (what the tools take as "language").'),
  schemaVersion: z.string(),
  createdAt: z.string(),
  updatedAt: z.string(),
  publicUrl: z
    .string()
    .describe('Where the game reads the document, with no sign-in: the live version for the active schema revision. A write to that revision is served there at once.'),
  schemaRevision: z.number().nullable().describe('The revision of the version the game is served; null when none is.'),
  versions: z.array(liveContentVersionOutputSchema).describe('One live version per schema revision the document has one for, by revision.'),
  schemaOutdated: z.boolean().describe('True when the document has no version for the active schema revision.'),
  referencesOutdated: z.boolean(),
  previousReleaseEdit: z.boolean(),
  publicStatus: z
    .enum(['served', 'legacy', 'not-resolved', 'missing-version'])
    .describe('What the public URL answers: served (the live version), legacy (an unversioned document), not-resolved or missing-version (an error).'),
  drafts: z
    .array(
      z.object({
        id: z.string().describe('The draft\'s version id.'),
        schemaRevision: z.number(),
        schemaVersion: z.string(),
        createdAt: z.string(),
        createdBy: z.string().describe('Who wrote it: the token\'s owner, or the person who generated it.'),
        source: z.string().describe('generated: made from another language\'s version (app_contents_copy_to_language); otherwise written with a token.'),
      }),
    )
    .describe('The pending drafts, one per revision at most: versions written with a token, or generated from another language\'s version, that wait for a person to accept or discard them in the CMS. The game is never served a draft.'),
  proposed: z
    .boolean()
    .describe('True for a proposed document: one a token created and no person accepted yet. It has drafts only, no version, is not a content of the app until a person accepts its draft in the CMS, and its publicUrl answers CONTENT_VERSION_MISSING. Read it with app_contents_get and draft true.'),
});

const contentVersionOutputSchema = z.object({
  id: z.string().describe('The version\'s id.'),
  contentId: z.string(),
  schemaRevision: z.number(),
  schemaVersion: z.string(),
  source: z.enum(['editor', 're-resolve', 'adopted', 'accepted', 'generated']),
  basedOnVersionId: z.string().nullable().describe('The version this one was made from, when known.'),
  createdAt: z.string(),
  createdBy: z.string(),
  live: z.boolean().describe('The newest version of the document for its revision that is not a draft.'),
  served: z.boolean().describe('Live, and its revision is the active one: what the game is served.'),
  schemaOutdated: z.boolean(),
  hasReferences: z.boolean(),
  resolvedAt: z.string().nullable(),
  draftStatus: z
    .enum(['pending', 'accepted', 'discarded', 'superseded'])
    .nullable()
    .describe('Null for a version a person saved. A version written with a token is a draft: pending until a person accepts or discards it in the CMS; superseded by a newer draft. A draft is never live or served.'),
  reviewedBy: z.string().nullable().describe('Who accepted or discarded the draft.'),
  reviewedAt: z.string().nullable(),
});

const outdatedReferenceOutputSchema = z.object({
  path: z.string(),
  type: z.enum(REFERENCE_KINDS),
  id: z.string(),
  reason: z.enum(['changed', 'missing', 'wrong-language', 'snapshot-stale']),
});

const jsonType = z.enum(['object', 'array', 'string', 'number', 'boolean', 'null']);

/** PIN P2: one child of a value too big to return whole. */
const outlineEntryOutputSchema = z.object({
  path: z.string().describe('The child\'s JSON pointer: pass it as path to read it.'),
  key: z.string().describe(`The child's key, or its index in an array. ${TYPED_TEXT}`),
  type: jsonType,
  bytes: z.number().describe('The child\'s size as compact JSON, in bytes.'),
  count: z.number().optional().describe('For an object or an array: how many children it has.'),
});

/** PIN P2 (D16): the value at `path`, whole, or an outline of it when it is above the limit. */
export const documentSliceShape = {
  path: z.string().describe('The JSON pointer that was read: "" for the whole document.'),
  type: jsonType.describe('The JSON type of the value at path.'),
  bytes: z.number().describe('The size of the value at path as compact JSON, in bytes.'),
  limitBytes: z.number().describe('The largest value returned whole (the server\'s MCP_MAX_RESULT_BYTES).'),
  truncated: z.boolean().describe('True when the value is above limitBytes: data is left out and outline lists its children instead.'),
  data: z.unknown().optional().describe(`The value at path (the whole document when path is ""). Left out when truncated. ${TYPED_TEXT}`),
  outline: z
    .array(outlineEntryOutputSchema)
    .optional()
    .describe('Only when truncated: the value\'s children in order, each with its pointer and size (the first 1,000; count says how many there are).'),
  count: z.number().optional().describe('Only when truncated: how many children the value has.'),
  hint: z.string().optional().describe('Only when truncated: what to call next.'),
};

/** What a content detail adds to the summary: the version it shows. */
const contentDetailShape = {
  version: contentVersionOutputSchema.nullable().describe('The version shown; null for an unversioned (legacy) document.'),
  resolvedAt: z.string().nullable(),
  outdatedReferences: z.array(outdatedReferenceOutputSchema),
  createdBy: z.string().describe('The email of whoever created the document.'),
  updatedBy: z.string().describe('The email of whoever changed it last.'),
};

/** One document with the version it shows, as `GET /api/apps/:id/contents/:contentId` answers it, and its data by `path`. */
export const contentOutputSchema = contentSummaryOutputSchema.extend({ ...contentDetailShape, ...documentSliceShape });

/** PIN P3: what create, update and resolve send back: the document's detail without its data, and the data's size. */
export const contentWrittenOutputSchema = contentSummaryOutputSchema.extend({
  ...contentDetailShape,
  bytes: z.number().describe('The size of the document the result shows, as compact JSON in bytes. Its data is left out: read it with app_contents_get.'),
});

export const contentDeletedOutputSchema = z.object({
  appId: z.string(),
  contentId: z.string(),
  deleted: z.literal(true),
});

/** What `POST …/versions/prepare` answers, with its copy under the same limit as `app_contents_get` (PIN P3). */
export const preparedVersionOutputSchema = z.object({
  schemaRevision: z.number().describe('The revision the copy was checked against.'),
  schemaVersion: z.string(),
  basedOnVersionId: z.string().nullable().describe('The version that was copied; null for an unversioned document.'),
  ok: z.boolean().describe('True when the copy passes that revision\'s checks as it is: it could be saved for that revision unchanged.'),
  issues: z
    .array(z.object({ path: z.string(), message: z.string(), code: z.string().optional() }))
    .describe('Every problem the copy has against that revision (each path is a JSON pointer into the document); empty when ok.'),
  ...documentSliceShape,
});

export const appsOutput = z.object({ apps: z.array(appSummaryOutputSchema) });
export const contentsOutput = z.object({ contents: z.array(contentSummaryOutputSchema) });

/** What `POST …/language-version` answers (Git Issue #55), the stored document without its data. */
export const languageVersionOutputSchema = z.object({
  sourceContentId: z.string(),
  sourceVersionId: z.string().describe('The source\'s live version that was copied.'),
  langCode: z.string(),
  name: z.string().describe('The target document\'s name.'),
  schemaRevision: z.number(),
  schemaVersion: z.string(),
  references: z.number().describe('References in the document.'),
  filled: z.number().describe('References filled from the target library or by a choice.'),
  matched: z
    .array(
      z.object({
        path: z.string(),
        type: z.enum(REFERENCE_KINDS),
        sourceId: z.string(),
        targetId: z.string(),
        label: z.string().nullable().describe('The source item\'s text.'),
        targetLabel: z.string().nullable().describe('The target item\'s text; null when the target library does not have it.'),
        chosen: z.boolean().describe('Filled by your choice rather than matched by key.'),
      }),
    )
    .describe('Every filled reference in document order, with both texts: check each pairing.'),
  missing: z
    .array(
      z.object({
        path: z.string().describe('JSON pointer of the reference in the document.'),
        type: z.enum(REFERENCE_KINDS),
        sourceId: z.string(),
        label: z.string().nullable().describe('The source item\'s text (a sound: its letter and phoneme); null when the source library no longer has it.'),
      }),
    )
    .describe('Every reference that could not be filled, in document order: what the target library still needs.'),
  missingByType: z.object({ grapheme: z.number(), word: z.number(), sound: z.number(), syllable: z.number(), sentence: z.number() }),
  needsChoice: z
    .array(
      z.object({
        path: z.string(),
        type: z.enum(REFERENCE_KINDS),
        sourceId: z.string(),
        label: z.string(),
        candidates: z.array(z.object({ id: z.string(), label: z.string() })),
      }),
    )
    .describe('References a match by key could get wrong (a key with a collision suffix -2, -3, … or a slug several target items share): give a choice for each (choices), from its candidates or another item.'),
  ready: z.boolean().describe('Nothing is missing and nothing needs a choice.'),
  dryRun: z.boolean(),
  pendingDraft: z
    .object({ id: z.string(), createdBy: z.string(), createdAt: z.string(), source: z.string() })
    .nullable()
    .describe('The target document\'s draft waiting for review, which creating replaces (supersedes); null when there is none.'),
  supersededDraftId: z.string().nullable().describe('The draft the stored one replaced; null when nothing was stored or none was waiting.'),
  content: contentWrittenOutputSchema.nullable().describe('The target document showing its new pending draft, without its data; null when nothing was stored.'),
});
