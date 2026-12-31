import { randomUUID } from 'node:crypto';
import type { CurrentUser } from '@/shared/auth/auth';
import { CodedConflictError, ConflictError, ForbiddenError, NotFoundError, UnprocessableEntityError, ValidationError } from '@/shared/http/errors';
import { checkDefinition, type DefinitionCheck } from './apps.compile';
import type { Definition, Problem } from './apps.definition';
import { importJsonSchema } from './apps.import';
import { publicStatusOf, servedDocumentOf, servedVersionOf } from './apps.content-versions';
import { createValidatorCache, type ValidatorCache } from './apps.json-schema';
import { mirrorSchemaOf } from './apps.mirror';
import {
  collectReferences,
  holdsReferences,
  outdatedReferencesOf,
  referenceKeyOf,
  replaceAt,
  resolveReferences,
  type ProjectedReference,
  type ProjectReferences,
  type Resolution,
} from './apps.references';
import { isReferenceKind, REFERENCE_KINDS, type ReferenceKind } from './apps.definition';
import type {
  AppContentDraftRecord,
  AppContentDraftSummaryRecord,
  AppContentPatch,
  AppContentRecord,
  AppContentSummaryRecord,
  AppContentVersionSummaryRecord,
  AppPatch,
  AppRecord,
  AppSchemaVersionRecord,
  AppsRepository,
  ContentVersionItem,
  AppContentVersionRecord,
  ContentVersionPatch,
  NewContentDraft,
  NewReference,
  ReferencesGone,
  RefusedSchemaVersionWrite,
  SchemaVersionToSave,
  UsageRecord,
} from './apps.repository';
import { byContentName } from './apps.repository';
import { SchemaFetchError, schemaUrlOf, type SchemaFetcher } from './apps.schema-fetcher';
import { isSchemaless, type SchemaState, type SchemaVersionsService, type VersionProvenance } from './apps.schema-versions.service';
import { adoptContent, isPreviousReleaseEdit } from './apps.startup';
import type {
  App,
  AppContent,
  AppContentSummary,
  AppSummary,
  ContentVersion,
  ContentVersionSummary,
  DraftContentVersion,
  EngineAppSchema,
  ChoiceNeeded,
  LanguageVersionResult,
  LiveContentVersion,
  MatchedReference,
  MissingReference,
  OutdatedReference,
  PreparedContentVersion,
  SchemaVersion,
  Usage,
} from './apps.types';
import type {
  CreateAppInput,
  CreateContentInput,
  CreateLanguageVersionInput,
  PrepareContentVersionInput,
  ResolveContentInput,
  UpdateAppInput,
  UpdateContentInput,
} from './apps.validation';

export interface AppsServiceDeps {
  repository: AppsRepository;
  /** Schema versions (spec 017): an app created with a definition saves it as its first version. */
  versions: SchemaVersionsService;
  /** Loads `<app url>/content-schema.json` (contract v2 §4); stubbed in tests. */
  fetchSchema: SchemaFetcher;
  /** Supplied by the languages feature (wired in app.ts); the repository re-checks atomically with the write. */
  languageExists: (code: string) => Promise<boolean>;
  /** Supplied by the engines feature (wired in app.ts): whether an initialized engine has this slug (spec 040). */
  engineExists: (slug: string) => Promise<boolean>;
  /** Supplied by the phonics feature (wired in app.ts): the public projections of references (spec 017). */
  projectReferences: ProjectReferences;
  /**
   * Supplied by the library feature (wired in app.ts): each reference's matching item in another language (Git Issue
   * #55). Without it nothing matches.
   */
  matchReferences?: MatchReferences;
  /** Compiled content validators (default: a bounded cache per app, version and schema text). */
  validators?: ValidatorCache;
  now?: () => Date;
  generateId?: () => string;
}

export interface AppsService {
  listApps: () => Promise<AppSummary[]>;
  getApp: (id: string) => Promise<App>;
  /**
   * The app linked to an engine and its active schema version (spec 040): nulls when no app is linked, `schema` null
   * when the app has no version yet. The engine itself is checked by the engines feature.
   */
  engineSchema: (engineSlug: string) => Promise<EngineAppSchema>;
  /**
   * `by` = the caller's email. With `definition`, it is saved as revision 1, active; deprecated: an uploaded `schema`,
   * imported and saved the same way. Without either, the app has no schema yet (no fetch): an admin saves its first
   * version later (builder or import).
   */
  createApp: (input: CreateAppInput, by: string) => Promise<App>;
  /**
   * Deprecated: fetches the app's schema once, imports it and saves it as a new version on the latest revision (not
   * activated, unless it is the app's first); an unchanged schema saves nothing.
   */
  reloadSchema: (id: string, by: string) => Promise<App>;
  /** `name`/`url`; deprecated `schema`: imported and saved as a new version on the latest revision, not activated. */
  updateApp: (id: string, input: UpdateAppInput, by: string) => Promise<App>;
  deleteApp: (id: string) => Promise<void>;

  // `base` = the public API origin (PUBLIC_API_BASE or the request's) for `publicUrl`.
  /** 404 when the app does not exist. `proposed`: the proposed documents too (Git Issue #120), in the same order. */
  listContents: (appId: string, langCode: string | undefined, base: string, options?: { proposed?: boolean }) => Promise<AppContentSummary[]>;
  /**
   * 404 unless the content belongs to the app. Shows the live version for `schemaRevision` (404 when it has none),
   * else the served version, else the newest live one, else the stored document (contract §8.3). `draft`: the pending
   * draft for the revision instead; a proposed document (Git Issue #120) is read only so (404 otherwise).
   */
  getContent: (appId: string, contentId: string, base: string, schemaRevision?: number, options?: { draft?: boolean }) => Promise<AppContent>;
  /** Every content version, newest first. */
  listContentVersions: (appId: string, contentId: string) => Promise<ContentVersionSummary[]>;
  /** One content version with its document (404 unless it is a version of the content). */
  getContentVersion: (appId: string, contentId: string, versionId: string) => Promise<ContentVersion>;
  /**
   * Re-resolves a content's live version for a revision (default active) as a new content version (contract
   * §8.3.3); a content the previous release wrote is adopted instead.
   */
  resolveContent: (appId: string, contentId: string, input: ResolveContentInput, by: ContentWriter, base: string) => Promise<AppContent>;
  /** Copies a version's document and checks it against a target revision; stores nothing (contract §8.3.2). */
  prepareContentVersion: (
    appId: string,
    contentId: string,
    input: PrepareContentVersionInput,
    base: string,
  ) => Promise<PreparedContentVersion>;
  /** `by` = the caller; a bearer caller's version is a pending draft (Git Issue #120). */
  createContent: (appId: string, input: CreateContentInput, by: ContentWriter, base: string) => Promise<AppContent>;
  /**
   * Contract §8.3 "PATCH rules": `data` (or a language change) writes a content version for the target schema version
   * (default active); a rename alone writes none.
   */
  updateContent: (
    appId: string,
    contentId: string,
    input: UpdateContentInput,
    by: ContentWriter,
    base: string,
  ) => Promise<AppContent>;
  /** A bearer caller deletes only a proposed document (Git Issue #120). */
  deleteContent: (appId: string, contentId: string, by: ContentWriter) => Promise<void>;
  /**
   * Accepts a pending draft (Git Issue #120): its document is checked and resolved again for its schema version and
   * stored as a live version (`source: accepted`), and the draft is marked accepted. `by` = the editor's email (the
   * route is session-only). 404 unknown version; 409 not a pending draft; 422 when it no longer validates.
   */
  acceptDraft: (appId: string, contentId: string, versionId: string, by: string, base: string) => Promise<AppContent>;
  /** Discards a pending draft (Git Issue #120); 404 unknown version, 409 not a pending draft. */
  discardDraft: (appId: string, contentId: string, versionId: string, by: string) => Promise<ContentVersionSummary>;
  /**
   * A language version of a document (Git Issue #55): its live version for the schema revision (default active),
   * each reference filled with the target language's match or the caller's choice. When nothing is missing and it is
   * not a dry run, stored as a pending draft (`generated`) of the target language's document of that name (a proposed
   * document when there is none), whoever the caller is. 400 same or unknown language; 404 unknown or proposed
   * source; 409 `CONTENT_VERSION_MISSING` no live version; 422 as a save when the filled document does not check.
   */
  createLanguageVersion: (
    appId: string,
    contentId: string,
    input: CreateLanguageVersionInput,
    by: ContentWriter,
    base: string,
  ) => Promise<LanguageVersionResult>;
  /** What the public endpoint serves (contract §6.6; 404 when unknown, 409 when nothing can be served). */
  publicDocument: (contentId: string) => Promise<PublicDocument>;
  /**
   * Git Issue #57: the document `publicDocument` serves, with its references resolved against the library as it is now
   * instead of the stored snapshot (URLs origin-relative). Reads only. 404 unknown; 409 `CONTENT_VERSION_MISSING`; 422
   * `CONTENT_INVALID` when a reference no longer resolves.
   */
  currentDocument: (contentId: string) => Promise<PublicDocument>;
  /** Git Issue #57: the documents of an engine's app in a language that `currentDocument` can read, by name, then id. */
  playableContents: (engineSlug: string, langCode: string) => Promise<{ id: string; name: string }[]>;
}

/**
 * Who writes a content (Git Issue #120): a write whose credential is not a session (an MCP tool, or REST with a bearer
 * token) stores its version as a pending draft.
 */
export type ContentWriter = Pick<CurrentUser, 'email' | 'credential'>;

/**
 * A reference in the target language (Git Issue #55): filled (matched by key, or the caller's choice) with both texts;
 * missing, with the source item's text; or needing a choice among candidates.
 */
export type ReferenceMatch =
  | { id: string; label: string | null; targetLabel: string | null; chosen: boolean }
  | { missing: true; label: string | null }
  | { choose: true; label: string; candidates: { id: string; label: string }[] };
/**
 * The match port: references of language `from`, keyed by `referenceKeyOf`, matched in language `to`; `choices` (keyed
 * the same) are taken as given.
 */
export type MatchReferences = (
  from: string,
  to: string,
  refs: readonly { type: ReferenceKind; id: string }[],
  choices: ReadonlyMap<string, string>,
) => Promise<Map<string, ReferenceMatch>>;
const noMatches: MatchReferences = (_from, _to, refs, choices) =>
  Promise.resolve(
    new Map(
      refs.map((ref): [string, ReferenceMatch] => {
        const chosen = choices.get(referenceKeyOf(ref));
        return [referenceKeyOf(ref), chosen === undefined ? { missing: true, label: null } : { id: chosen, label: null, targetLabel: null, chosen: true }];
      }),
    ),
  );

const isDraftWriter = (by: ContentWriter): boolean => by.credential !== 'session';

/** What a token may not do to gameplay data (Git Issue #120): it would change what the games are served at once. */
const tokenRefused = (what: string) =>
  new ForbiddenError(`${what} changes what the games are served at once, so it needs a person signed in to the CMS`);

/** What a content detail shows (Git Issue #120): one of its versions, or one of its drafts. */
type Shown = ContentVersionItem | AppContentDraftRecord;
const isDraft = (shown: Shown): shown is AppContentDraftRecord => 'status' in shown;

/** A draft of a version the service built (Git Issue #120): the same document, no snapshot, not a proposed document. */
const draftOf = ({ resolved: _resolved, ...version }: AppContentVersionRecord): NewContentDraft => ({ ...version, name: null, langCode: null });

/**
 * A content's history (Git Issue #120): its drafts and versions, newest first. Two tables, so by `createdAt`; at the
 * same instant drafts come first, each list keeping its own order (both are newest first).
 */
const newestFirst = (drafts: readonly ContentVersionSummary[], versions: readonly ContentVersionSummary[]): ContentVersionSummary[] => {
  const out: ContentVersionSummary[] = [];
  let d = 0;
  let v = 0;
  while (d < drafts.length || v < versions.length) {
    const draft = drafts[d];
    const version = versions[v];
    if (draft && (!version || draft.createdAt >= version.createdAt)) {
      out.push(draft);
      d += 1;
    } else if (version) {
      out.push(version);
      v += 1;
    }
  }
  return out;
};

/** A public document and the schema version of the content version it comes from (null for a legacy document). */
export interface PublicDocument {
  document: Record<string, unknown>;
  schemaVersion: string | null;
}

/** A usage record as the contract's `Usage` (contract §8.5). */
export const toUsage = (u: UsageRecord): Usage => ({
  appId: u.appId,
  appName: u.appName,
  contentId: u.contentId,
  contentName: u.contentName,
  langCode: u.langCode,
  contentVersionId: u.contentVersionId,
  schemaRevision: u.schemaRevision,
  schemaVersion: u.schemaVersion,
  active: u.active,
  references: u.references.map((r) => ({ path: r.path, type: r.type as Usage['references'][number]['type'], id: r.id })),
});

/** Where contents are served without credentials (mounted by app.ts). */
export const PUBLIC_CONTENTS_PATH = '/api/public/contents';

export const publicUrlOf = (base: string, contentId: string): string => `${base}${PUBLIC_CONTENTS_PATH}/${contentId}`;

const unknownLanguage = (code: string) =>
  new ValidationError(`Unknown language "${code}"`, [{ path: ['langCode'], message: `Unknown language "${code}"` }]);

const toSummary = (row: AppRecord, contentCount: number, state: SchemaState): AppSummary => ({
  id: row.id,
  name: row.name,
  url: row.url,
  schemaVersion: row.schemaVersion,
  contentCount,
  createdAt: row.createdAt.toISOString(),
  updatedAt: row.updatedAt.toISOString(),
  schemaRevision: state.schemaRevision,
  latestSchemaRevision: state.latestSchemaRevision,
  schemaStatus: state.schemaStatus,
  engineSlug: row.engineSlug,
});

export const toApp = (row: AppRecord, contentCount: number, state: SchemaState): App => ({
  ...toSummary(row, contentCount, state),
  // The active version's full compiled schema; the stored mirror (or what the previous release wrote) otherwise.
  schema: state.schema ?? row.schema,
  createdBy: row.createdBy,
  schemaUrl: schemaUrlOf(row.url),
  schemaFetchedAt: row.schemaFetchedAt?.toISOString() ?? null,
  ...(state.schemaProblems === undefined ? {} : { schemaProblems: state.schemaProblems }),
});

/** 422 SCHEMA_DEFINITION_INVALID with the check's errors, warnings and version suggestion (contract §7.2). */
const definitionInvalid = (check: DefinitionCheck, extraWarnings: readonly Problem[] = []) =>
  new UnprocessableEntityError(
    'SCHEMA_DEFINITION_INVALID',
    `The definition has ${String(check.errors.length)} error${check.errors.length === 1 ? '' : 's'}`,
    { errors: check.errors, warnings: [...extraWarnings, ...check.warnings], versionSuggestion: check.versionSuggestion },
  );

/** A deprecated schema (uploaded or fetched) imported and checked against the latest definition; 422 otherwise. */
function importChecked(schema: unknown, latest: Definition | null): { definition: Definition; check: DefinitionCheck } {
  const imported = importJsonSchema(schema);
  if (!imported.ok) throw new UnprocessableEntityError('IMPORT_FAILED', `The schema cannot be imported: ${imported.reason}`);
  const check = checkDefinition(imported.definition, latest);
  if (!check.ok) throw definitionInvalid(check, imported.warnings);
  return { definition: imported.definition, check };
}

/** One fetch of `<app url>/content-schema.json`, on an admin's request; fetch problems are 422 SCHEMA_FETCH_FAILED. */
async function fetchOnce(fetchSchema: SchemaFetcher, appUrl: string): Promise<{ schema: Record<string, unknown>; schemaUrl: string }> {
  const schemaUrl = schemaUrlOf(appUrl);
  try {
    return { schema: await fetchSchema(schemaUrl), schemaUrl };
  } catch (error: unknown) {
    if (!(error instanceof SchemaFetchError)) throw error;
    throw new UnprocessableEntityError('SCHEMA_FETCH_FAILED', `Could not fetch the app schema from ${schemaUrl}: ${error.reason}`);
  }
}

const appNotFound = (id: string) => new NotFoundError(`App ${id} not found`);
const unknownEngine = (slug: string) =>
  new ValidationError(`Unknown engine "${slug}"`, [{ path: ['engineSlug'], message: `Unknown engine "${slug}"` }]);
/** 409 ENGINE_ALREADY_LINKED (spec 040): the engine's schema is another app's. */
const engineLinked = (engineSlug: string, other: AppRecord | undefined) =>
  new CodedConflictError('ENGINE_ALREADY_LINKED', `The engine "${engineSlug}" is already linked to the app "${other?.name ?? 'another app'}"`, {
    engineSlug,
    appId: other?.id ?? null,
    appName: other?.name ?? null,
  });
const nameTaken = (name: string) => new ConflictError(`An app named "${name}" already exists`);
const contentNotFound = (id: string) => new NotFoundError(`Content ${id} not found`);
const contentNameTaken = (name: string, langCode: string) =>
  new ConflictError(`A content named "${name}" already exists for this app in "${langCode}"`);
const revisionUnknown = (appId: string, revision: number) =>
  new UnprocessableEntityError('SCHEMA_REVISION_UNKNOWN', `App ${appId} has no schema revision ${String(revision)}`, {
    schemaRevision: revision,
  });
const versionMissing = (contentId: string, revision: number) =>
  new CodedConflictError('CONTENT_VERSION_MISSING', `Content ${contentId} has no version for schema revision ${String(revision)}`, {
    schemaRevision: revision,
  });
const contentVersionUnknown = (versionId: string) =>
  new UnprocessableEntityError('CONTENT_VERSION_UNKNOWN', `Content version ${versionId} is not a version of this content`, {
    contentVersionId: versionId,
  });
/** 409: the version is not a pending draft (Git Issue #120). */
const notPending = (versionId: string) =>
  new ConflictError(`Content version ${versionId} is not a pending draft: only a pending draft can be accepted or discarded`);
const noSchemaYet = (appId: string) =>
  new UnprocessableEntityError('SCHEMA_REVISION_UNKNOWN', `App ${appId} has no schema version yet: an admin must save or import one`, {
    schemaRevision: null,
  });
const plural = (n: number, word: string): string => `${String(n)} ${word}${n === 1 ? '' : 's'}`;

export function createAppsService({
  repository,
  versions,
  fetchSchema,
  languageExists,
  engineExists,
  projectReferences,
  matchReferences = noMatches,
  validators = createValidatorCache(),
  now = () => new Date(),
  generateId = randomUUID,
}: AppsServiceDeps): AppsService {
  const countOf = async (id: string): Promise<number> => (await repository.contentCounts()).get(id) ?? 0;
  const appOf = async (row: AppRecord): Promise<App> => toApp(row, await countOf(row.id), await versions.stateOf(row));

  const findApp = async (id: string): Promise<AppRecord> => {
    const row = await repository.findApp(id);
    if (!row) throw appNotFound(id);
    return row;
  };

  /**
   * Checks a link before any write (spec 040): the engine is initialized (400 otherwise) and no other app has it (409).
   * The repository re-checks the second atomically with the write. `appId` is the app being changed, if any.
   */
  const checkEngineLink = async (engineSlug: string | null | undefined, appId?: string): Promise<void> => {
    if (engineSlug === undefined || engineSlug === null) return;
    if (!(await engineExists(engineSlug))) throw unknownEngine(engineSlug);
    const other = await repository.findAppByEngine(engineSlug);
    if (other && other.id !== appId) throw engineLinked(engineSlug, other);
  };
  /** A write refused by the repository because another app took the engine meanwhile. */
  const engineTakenMeanwhile = async (engineSlug: string) => engineLinked(engineSlug, await repository.findAppByEngine(engineSlug));

  const findContent = async (appId: string, contentId: string): Promise<AppContentRecord> => {
    const row = await repository.findContent(contentId);
    if (row?.appId !== appId) throw contentNotFound(contentId);
    return row;
  };

  /** 422 CONTENT_INVALID listing the problems (at most 50; the message gives the total). */
  const validateDocument = (app: AppRecord, data: Record<string, unknown>): void => {
    const result = validators.validate(app, data);
    if (result.valid) return;
    throw new UnprocessableEntityError(
      'CONTENT_INVALID',
      `Content does not match the app schema ${app.schemaVersion} (${plural(result.total, 'problem')})`,
      result.issues,
    );
  };

  /** Validates against a schema version's authoring schema (validators cached per version id). */
  const validateAgainst = (version: AppSchemaVersionRecord, data: Record<string, unknown>): void => {
    const result = validators.validate(
      { id: version.appId, activeSchemaId: version.id, schemaVersion: version.schemaVersion, schema: version.compiled },
      data,
    );
    if (result.valid) return;
    throw new UnprocessableEntityError(
      'CONTENT_INVALID',
      `Content does not match the schema version ${version.schemaVersion} (revision ${String(version.revision)}, ${plural(result.total, 'problem')})`,
      result.issues,
    );
  };

  /** The target schema version: the revision asked for (422 when the app has none), else the active one. */
  const targetOf = async (app: AppRecord, revision: number | undefined): Promise<AppSchemaVersionRecord | undefined> => {
    if (revision !== undefined) {
      const version = await repository.findSchemaVersion(app.id, revision);
      if (!version) throw revisionUnknown(app.id, revision);
      return version;
    }
    return app.activeSchemaId === null ? undefined : repository.findSchemaVersionById(app.activeSchemaId);
  };

  /** Checks and resolves the references of a document in a language; 422 CONTENT_INVALID on any problem. */
  const resolve = async (
    version: AppSchemaVersionRecord,
    data: Record<string, unknown>,
    langCode: string,
    base: string,
  ): Promise<Extract<Resolution, { ok: true }>> => {
    const resolution = await resolveReferences(version.definition, data, langCode, base, projectReferences);
    if (resolution.ok) return resolution;
    throw new UnprocessableEntityError(
      'CONTENT_INVALID',
      `Content has ${plural(resolution.issues.length, 'reference problem')}`,
      resolution.issues,
    );
  };

  const newVersion = (
    content: { id: string; appId: string },
    target: AppSchemaVersionRecord,
    data: Record<string, unknown>,
    resolution: Extract<Resolution, { ok: true }>,
    basedOnVersionId: string | null,
    at: Date,
    by: string,
  ): { version: AppContentVersionRecord; references: NewReference[] } => ({
    version: {
      id: generateId(),
      contentId: content.id,
      appId: content.appId,
      schemaId: target.id,
      schemaVersion: target.schemaVersion,
      data,
      resolved: resolution.resolved,
      hasReferences: resolution.hasReferences,
      source: 'editor',
      basedOnVersionId,
      createdAt: at,
      createdBy: by,
    },
    references: resolution.references,
  });

  /** A content version or draft of this content (422 CONTENT_VERSION_UNKNOWN otherwise). */
  const checkBasedOn = async (contentId: string, versionId: string | undefined): Promise<void> => {
    if (versionId === undefined) return;
    if (!(await repository.findContentVersion(contentId, versionId)) && !(await repository.findDraft(contentId, versionId))) {
      throw contentVersionUnknown(versionId);
    }
  };

  /** 422 CONTENT_INVALID: a referenced item was deleted while the save ran (the repository found it gone under lock). */
  const referencesGone = ({ referencesGone: gone }: ReferencesGone): UnprocessableEntityError =>
    new UnprocessableEntityError(
      'CONTENT_INVALID',
      `Content has ${plural(gone.length, 'reference problem')}`,
      gone.map((r) => ({ path: r.path, message: `There is no ${r.refType} ${r.targetId}`, code: 'REFERENCE_NOT_FOUND' })),
    );

  /** The repository's outcome of a content write, as the content or the matching error. */
  const written = (
    row: AppContentRecord | 'not-found' | 'no-language' | 'taken' | ReferencesGone,
    current: AppContentRecord,
    name: string | undefined,
    langCode: string | undefined,
  ): AppContentRecord => {
    if (typeof row === 'object' && 'referencesGone' in row) throw referencesGone(row);
    if (row === 'not-found') throw contentNotFound(current.id);
    if (row === 'no-language') throw unknownLanguage(langCode ?? current.langCode);
    if (row === 'taken') throw contentNameTaken(name ?? current.name, langCode ?? current.langCode);
    return row;
  };

  /** An app's schema versions by id: their revision and version string. */
  type Revisions = Map<string, { revision: number; schemaVersion: string }>;
  const revisionsOf = async (appId: string): Promise<Revisions> =>
    new Map((await repository.listSchemaVersions(appId)).map((v) => [v.id, { revision: v.revision, schemaVersion: v.schemaVersion }]));
  const revisionIn = (revisions: Revisions, schemaId: string): number => revisions.get(schemaId)?.revision ?? 0;

  /** The previous release wrote the content after this release last did (contract §8.3.4). */
  const previousReleaseEditOf = (row: AppContentSummaryRecord): boolean =>
    row.syncedAt !== null && row.syncedAt.getTime() !== row.updatedAt.getTime();

  /** Whether an unversioned stored document holds values at the active version's reference fields. */
  const storedHoldsReferences = async (app: AppRecord, data: Record<string, unknown>): Promise<boolean> => {
    if (app.activeSchemaId === null) return false;
    const active = await repository.findSchemaVersionById(app.activeSchemaId);
    return active !== undefined && holdsReferences(active.definition, data);
  };

  const versionSummaryView = (
    app: AppRecord,
    revisions: Revisions,
    v: AppContentVersionSummaryRecord,
    live: boolean,
  ): ContentVersionSummary => ({
    id: v.id,
    contentId: v.contentId,
    schemaRevision: revisionIn(revisions, v.schemaId),
    schemaVersion: v.schemaVersion,
    source: v.source as ContentVersionSummary['source'],
    basedOnVersionId: v.basedOnVersionId,
    createdAt: v.createdAt.toISOString(),
    createdBy: v.createdBy,
    live,
    served: live && v.schemaId === app.activeSchemaId,
    schemaOutdated: v.schemaId !== app.activeSchemaId,
    hasReferences: v.hasReferences,
    resolvedAt: v.hasSnapshot ? v.createdAt.toISOString() : null,
    draftStatus: null,
    reviewedBy: null,
    reviewedAt: null,
  });

  /** A draft as a version summary (Git Issue #120): never live, never served, no snapshot. */
  const draftSummaryView = (app: AppRecord, revisions: Revisions, d: AppContentDraftSummaryRecord): ContentVersionSummary => ({
    id: d.id,
    contentId: d.contentId,
    schemaRevision: revisionIn(revisions, d.schemaId),
    schemaVersion: d.schemaVersion,
    source: d.source as ContentVersionSummary['source'],
    basedOnVersionId: d.basedOnVersionId,
    createdAt: d.createdAt.toISOString(),
    createdBy: d.createdBy,
    live: false,
    served: false,
    schemaOutdated: d.schemaId !== app.activeSchemaId,
    hasReferences: d.hasReferences,
    resolvedAt: null,
    draftStatus: d.status,
    reviewedBy: d.reviewedBy,
    reviewedAt: d.reviewedAt?.toISOString() ?? null,
  });

  /** One live content version whose references are checked (contract §9). */
  interface StaleEntry {
    versionId: string;
    hasReferences: boolean;
    hasSnapshot: boolean;
    langCode: string;
    /** It is the served version of a content with a pending previous-release edit. */
    pending: boolean;
  }
  type Staleness = Map<string, OutdatedReference[]>;

  const entriesOf = (app: AppRecord, row: AppContentSummaryRecord, live: readonly AppContentVersionSummaryRecord[]): StaleEntry[] =>
    live.map((v) => ({
      versionId: v.id,
      hasReferences: v.hasReferences,
      hasSnapshot: v.hasSnapshot,
      langCode: row.langCode,
      pending: previousReleaseEditOf(row) && v.schemaId === app.activeSchemaId,
    }));

  /** The outdated references of live versions, computed now: one projection pass per language (research R12). */
  const stalenessOf = async (entries: readonly StaleEntry[]): Promise<Staleness> => {
    const out: Staleness = new Map();
    const withRefs = entries.filter((e) => e.hasReferences);
    if (withRefs.length === 0) return out;
    const rows = await repository.listReferences(withRefs.map((e) => e.versionId));
    const rowsOf = new Map<string, typeof rows>();
    for (const r of rows) rowsOf.set(r.contentVersionId, [...(rowsOf.get(r.contentVersionId) ?? []), r]);
    const languages = new Map<string, StaleEntry[]>();
    for (const e of withRefs) languages.set(e.langCode, [...(languages.get(e.langCode) ?? []), e]);
    for (const [langCode, group] of languages) {
      const targets = new Map<string, { type: ReferenceKind; id: string }>();
      for (const e of group) {
        for (const r of rowsOf.get(e.versionId) ?? []) {
          if (isReferenceKind(r.refType)) targets.set(`${r.refType}:${r.targetId}`, { type: r.refType, id: r.targetId });
        }
      }
      const projected = targets.size === 0 ? new Map<string, ProjectedReference>() : await projectReferences(langCode, [...targets.values()], '');
      for (const e of group) out.set(e.versionId, outdatedReferencesOf(rowsOf.get(e.versionId) ?? [], projected, !e.hasSnapshot || e.pending));
    }
    return out;
  };
  const isOutdated = (staleness: Staleness, versionId: string): boolean => (staleness.get(versionId)?.length ?? 0) > 0;

  const summaryView = (
    app: AppRecord,
    revisions: Revisions,
    row: AppContentSummaryRecord,
    live: readonly AppContentVersionSummaryRecord[],
    holds: boolean,
    base: string,
    staleness: Staleness,
    drafts: readonly AppContentDraftSummaryRecord[],
  ): AppContentSummary => {
    const served = servedVersionOf(live, app.activeSchemaId);
    const pending: DraftContentVersion[] = drafts
      .filter((d) => d.status === 'pending')
      .map((d) => ({
        id: d.id,
        schemaRevision: revisionIn(revisions, d.schemaId),
        schemaVersion: d.schemaVersion,
        createdAt: d.createdAt.toISOString(),
        createdBy: d.createdBy,
        source: d.source as DraftContentVersion['source'],
      }))
      .sort((a, b) => a.schemaRevision - b.schemaRevision);
    const versions: LiveContentVersion[] = live
      .map((v) => ({
        id: v.id,
        schemaRevision: revisionIn(revisions, v.schemaId),
        schemaVersion: v.schemaVersion,
        createdAt: v.createdAt.toISOString(),
        createdBy: v.createdBy,
        active: v.schemaId === app.activeSchemaId,
        schemaOutdated: v.schemaId !== app.activeSchemaId,
        referencesOutdated: isOutdated(staleness, v.id),
      }))
      .sort((a, b) => a.schemaRevision - b.schemaRevision);
    return {
      id: row.id,
      appId: row.appId,
      name: row.name,
      langCode: row.langCode,
      schemaVersion: served?.schemaVersion ?? row.schemaVersion,
      createdAt: row.createdAt.toISOString(),
      updatedAt: row.updatedAt.toISOString(),
      publicUrl: publicUrlOf(base, row.id),
      schemaRevision: served ? revisionIn(revisions, served.schemaId) : null,
      versions,
      schemaOutdated: served === undefined,
      referencesOutdated: served !== undefined && isOutdated(staleness, served.id),
      previousReleaseEdit: previousReleaseEditOf(row),
      publicStatus: publicStatusOf({
        versioned: live.length > 0,
        served: served && { hasReferences: served.hasReferences, resolved: served.hasSnapshot },
        storedHoldsReferences: holds,
      }),
      drafts: pending,
      proposed: false,
    };
  };

  /** A content's live versions (newest first). */
  const liveOf = async (contentId: string): Promise<AppContentVersionSummaryRecord[]> =>
    (await repository.liveContentVersions([contentId])).get(contentId) ?? [];
  /** A content's drafts of every status (newest first, Git Issue #120). */
  const draftsOf = async (contentId: string): Promise<AppContentDraftSummaryRecord[]> =>
    (await repository.listDrafts([contentId])).get(contentId) ?? [];

  /** A content with the document of `shown` (a version or a draft of it), else the stored document (unversioned). */
  const contentView = async (app: AppRecord, row: AppContentRecord, base: string, shown: Shown | undefined): Promise<AppContent> => {
    const [revisions, live, drafts] = await Promise.all([revisionsOf(app.id), liveOf(row.id), draftsOf(row.id)]);
    const holds = live.length === 0 && (await storedHoldsReferences(app, row.data));
    const staleness = await stalenessOf(entriesOf(app, row, live));
    const version =
      shown &&
      (isDraft(shown) ? draftSummaryView(app, revisions, shown) : versionSummaryView(app, revisions, { ...shown, hasSnapshot: shown.resolved !== null }, shown.live));
    return {
      ...summaryView(app, revisions, row, live, holds, base, staleness, drafts),
      data: shown?.data ?? row.data,
      version: version ?? null,
      resolvedAt: version?.resolvedAt ?? null,
      outdatedReferences: shown && !isDraft(shown) && shown.live ? (staleness.get(shown.id) ?? []) : [],
      createdBy: row.createdBy,
      updatedBy: row.updatedBy,
    };
  };

  /** The detail without a revision: the served version, else the newest live one, else the stored document. */
  const defaultShown = async (app: AppRecord, contentId: string): Promise<ContentVersionItem | undefined> => {
    const live = await liveOf(contentId);
    const shown = servedVersionOf(live, app.activeSchemaId) ?? live[0];
    return shown && repository.findContentVersion(contentId, shown.id);
  };

  /** A proposed document of the app (Git Issue #120): no content row, at least one pending draft (newest first). */
  interface Proposal {
    pending: AppContentDraftSummaryRecord[];
  }
  const proposalOf = async (appId: string, contentId: string): Promise<Proposal | undefined> => {
    if (await repository.findContent(contentId)) return undefined;
    const pending = ((await repository.listDrafts([contentId])).get(contentId) ?? []).filter(
      (d) => d.status === 'pending' && d.name !== null && d.appId === appId,
    );
    return pending.length === 0 ? undefined : { pending };
  };

  /** A proposed document as a content (Git Issue #120): never served (no content row), no versions, its drafts. */
  const proposalSummary = (revisions: Revisions, { pending }: Proposal, base: string): AppContentSummary => {
    // Newest first: the name and language are the newest draft's (a token may rename it).
    const [newest] = pending;
    const oldest = pending[pending.length - 1];
    if (!newest || !oldest) throw new Error('A proposed document has a pending draft');
    return {
      id: newest.contentId,
      appId: newest.appId,
      name: newest.name ?? '',
      langCode: newest.langCode ?? '',
      schemaVersion: newest.schemaVersion,
      createdAt: oldest.createdAt.toISOString(),
      updatedAt: newest.createdAt.toISOString(),
      publicUrl: publicUrlOf(base, newest.contentId),
      schemaRevision: null,
      versions: [],
      schemaOutdated: true,
      referencesOutdated: false,
      previousReleaseEdit: false,
      publicStatus: 'missing-version',
      drafts: pending
        .map((d) => ({
          id: d.id,
          schemaRevision: revisionIn(revisions, d.schemaId),
          schemaVersion: d.schemaVersion,
          createdAt: d.createdAt.toISOString(),
          createdBy: d.createdBy,
          source: d.source as DraftContentVersion['source'],
        }))
        .sort((a, b) => a.schemaRevision - b.schemaRevision),
      proposed: true,
    };
  };

  /** A proposed document with one of its drafts shown. */
  const proposalView = async (app: AppRecord, proposal: Proposal, base: string, shown: AppContentDraftRecord): Promise<AppContent> => {
    const revisions = await revisionsOf(app.id);
    const oldest = proposal.pending[proposal.pending.length - 1];
    return {
      ...proposalSummary(revisions, proposal, base),
      data: shown.data,
      version: draftSummaryView(app, revisions, shown),
      resolvedAt: null,
      outdatedReferences: [],
      createdBy: oldest?.createdBy ?? shown.createdBy,
      updatedBy: shown.createdBy,
    };
  };

  /** The proposed document after a token wrote `stored`, one of its drafts. */
  const proposalWritten = async (app: AppRecord, stored: AppContentDraftRecord, base: string): Promise<AppContent> => {
    const proposal = await proposalOf(app.id, stored.contentId);
    if (!proposal) throw contentNotFound(stored.contentId);
    return proposalView(app, proposal, base, stored);
  };

  /** The schema version a draft read is for: the revision asked for, else the active one; 404 when the app has none. */
  const draftTargetOf = async (app: AppRecord, contentId: string, schemaRevision: number | undefined): Promise<AppSchemaVersionRecord> => {
    const target =
      schemaRevision === undefined
        ? app.activeSchemaId === null
          ? undefined
          : await repository.findSchemaVersionById(app.activeSchemaId)
        : await repository.findSchemaVersion(app.id, schemaRevision);
    if (!target) throw new NotFoundError(`Content ${contentId} has no pending draft for schema revision ${String(schemaRevision ?? 'none')}`);
    return target;
  };

  /** The pending draft of a content for a schema version, with its document (404 when there is none). */
  const pendingDraftShown = async (contentId: string, schemaId: string, revision: number): Promise<AppContentDraftRecord> => {
    const draft = (await draftsOf(contentId)).find((d) => d.status === 'pending' && d.schemaId === schemaId);
    const found = draft && (await repository.findDraft(contentId, draft.id));
    if (!found) throw new NotFoundError(`Content ${contentId} has no pending draft for schema revision ${String(revision)}`);
    return found;
  };

  /** Stores a pending draft and shows the content with it (Git Issue #120). */
  const draftWritten = async (app: AppRecord, row: AppContentRecord, version: AppContentVersionRecord, base: string): Promise<AppContent> => {
    const stored = await repository.insertDraft(draftOf(version));
    if (typeof stored === 'string') throw contentNotFound(row.id);
    return contentView(app, row, base, stored);
  };

  /** A draft of the content that is pending: 404 unknown, 409 anything else (a reviewed draft, or a version). */
  const pendingDraftOf = async (contentId: string, versionId: string): Promise<AppContentDraftRecord> => {
    const found = await repository.findDraft(contentId, versionId);
    if (found?.status === 'pending') return found;
    if (found || (await repository.findContentVersion(contentId, versionId))) throw notPending(versionId);
    throw new NotFoundError(`Content ${contentId} has no version ${versionId}`);
  };

  /** A token's rename keeps the previous release's edit detectable: it adopted nothing (Git Issue #120). */
  const tokenPatch = (row: AppContentRecord, patch: ContentVersionPatch): AppContentPatch =>
    isPreviousReleaseEdit(row) ? { ...patch, syncedAt: row.syncedAt } : patch;

  /**
   * Adopts a content the previous release wrote (an edit, or a content it created without a version) before this
   * release writes it (contract §8.3.4); returns the content afterwards, or undefined when there is nothing to adopt.
   */
  const adoptBeforeWrite = async (app: AppRecord, row: AppContentRecord, base: string): Promise<AppContentRecord | undefined> => {
    if (app.activeSchemaId === null) return undefined;
    if (!isPreviousReleaseEdit(row) && (await liveOf(row.id)).length > 0) return undefined;
    return adoptContent({ repository, projectReferences, now, generateId }, app, row, base);
  };

  /**
   * A change to a proposed document (Git Issue #120): only a token makes one (a new draft of it, superseding its
   * pending draft for the revision); a session accepts or discards its drafts instead.
   */
  const updateProposal = async (
    app: AppRecord,
    contentId: string,
    { pending }: Proposal,
    { name, langCode, data, schemaRevision, basedOnVersionId }: UpdateContentInput,
    by: ContentWriter,
    base: string,
  ): Promise<AppContent> => {
    const [newest] = pending;
    if (!newest?.name || !newest.langCode) throw contentNotFound(contentId);
    if (!isDraftWriter(by)) throw new NotFoundError(`Content ${contentId} is a proposed document: accept or discard its draft instead`);
    if (langCode !== undefined && langCode !== newest.langCode) throw tokenRefused('Moving a document to another language');
    const target = await targetOf(app, schemaRevision);
    if (!target) throw revisionUnknown(app.id, schemaRevision ?? 0);
    const from = pending.find((d) => d.schemaId === target.id) ?? newest;
    const document = data ?? (await repository.findDraft(contentId, from.id))?.data;
    if (document === undefined) throw contentNotFound(contentId);
    if (basedOnVersionId !== undefined && !(await repository.findDraft(contentId, basedOnVersionId))) throw contentVersionUnknown(basedOnVersionId);
    validateAgainst(target, document);
    const resolution = await resolve(target, document, newest.langCode, base);
    const { version } = newVersion({ id: contentId, appId: app.id }, target, document, resolution, basedOnVersionId ?? from.id, now(), by.email);
    const stored = await repository.insertDraft({ ...draftOf(version), name: name ?? newest.name, langCode: newest.langCode });
    if (stored === 'no-app') throw appNotFound(app.id);
    if (stored === 'no-language') throw unknownLanguage(newest.langCode);
    if (stored === 'taken') throw contentNameTaken(name ?? newest.name, newest.langCode);
    if (stored === 'not-found') throw contentNotFound(contentId);
    return proposalWritten(app, stored, base);
  };

  /** Accepts a proposed document's draft (Git Issue #120): its content row and first live version, in one write. */
  const acceptProposal = async (app: AppRecord, contentId: string, versionId: string, by: string, base: string): Promise<AppContent> => {
    const draft = await pendingDraftOf(contentId, versionId);
    if (draft.name === null || draft.langCode === null) throw notPending(versionId);
    const target = await repository.findSchemaVersionById(draft.schemaId);
    if (!target) throw new NotFoundError(`The schema version of draft ${versionId} is gone`);
    validateAgainst(target, draft.data);
    const resolution = await resolve(target, draft.data, draft.langCode, base);
    const at = now();
    const row: AppContentRecord = {
      id: contentId,
      appId: app.id,
      name: draft.name,
      langCode: draft.langCode,
      schemaVersion: target.schemaVersion,
      data: draft.data,
      createdAt: at,
      updatedAt: at,
      createdBy: draft.createdBy,
      updatedBy: by,
      syncedAt: null,
    };
    const { version, references } = newVersion(row, target, draft.data, resolution, draft.id, at, by);
    version.source = 'accepted';
    const stored = await repository.acceptDraft(contentId, draft.id, version, references, { updatedAt: at, updatedBy: by }, { by, at }, row);
    if (stored === 'not-pending') throw notPending(versionId);
    if (stored === 'no-app') throw appNotFound(app.id);
    return shownAfterWrite(app, written(stored, row, undefined, undefined), version.id, base);
  };

  /** The content after a write that stored `versionId`. */
  const shownAfterWrite = async (app: AppRecord, row: AppContentRecord, versionId: string, base: string): Promise<AppContent> =>
    contentView(app, row, base, await repository.findContentVersion(row.id, versionId));

  return {
    listApps: async () => {
      const [apps, counts] = await Promise.all([repository.listApps(), repository.contentCounts()]);
      const states = await versions.statesOf(apps);
      return apps.flatMap((row) => {
        const state = states.get(row.id);
        return state === undefined ? [] : [toSummary(row, counts.get(row.id) ?? 0, state)];
      });
    },

    getApp: async (id) => appOf(await findApp(id)),

    engineSchema: async (engineSlug) => {
      const row = await repository.findAppByEngine(engineSlug);
      if (!row) return { app: null, schema: null };
      const state = await versions.stateOf(row);
      // Two reads: a version activated in between is the one returned (its revision wins), and an app or version gone
      // in between is no schema, never a 404 about the app on an engine route (review T007).
      let schema: SchemaVersion | null = null;
      if (row.activeSchemaId !== null) {
        try {
          schema = await versions.getActive(row.id);
        } catch (error: unknown) {
          if (!(error instanceof NotFoundError)) throw error;
        }
      }
      return {
        app: {
          id: row.id,
          name: row.name,
          schemaStatus: state.schemaStatus,
          schemaRevision: schema?.revision ?? state.schemaRevision,
          latestSchemaRevision: state.latestSchemaRevision,
        },
        schema,
      };
    },

    createApp: async ({ name, url, schema: uploaded, definition, engineSlug }, by) => {
      await checkEngineLink(engineSlug);
      // Checked before the app exists, so an invalid definition or schema creates nothing.
      let first: { definition: Definition; check: DefinitionCheck; provenance: VersionProvenance } | undefined;
      if (definition !== undefined) {
        const check = checkDefinition(definition);
        if (!check.ok) throw definitionInvalid(check);
        first = { definition, check, provenance: { source: 'builder', sourceUrl: null } };
      } else if (uploaded !== undefined) {
        first = { ...importChecked(uploaded, null), provenance: { source: 'import-upload', sourceUrl: null } };
      }
      const at = now();
      const id = generateId();
      const row = await repository.insertApp(
        {
          id,
          name,
          url,
          // Without a schema: nothing to validate against or import until a first version is saved.
          schema: first?.check.compiled ? mirrorSchemaOf(first.check.compiled) : {},
          schemaVersion: first?.definition.schemaVersion ?? '',
          schemaFetchedAt: null,
          activeSchemaId: null,
          engineSlug: engineSlug ?? null,
          createdAt: at,
          updatedAt: at,
          createdBy: by,
        },
        // Stored with the app, atomically: a new app never lacks the first version it was created with.
        first && {
          version: versions.firstVersionRow(id, first.definition, first.check, first.provenance, by),
          activationId: generateId(),
        },
      );
      if (row === 'taken') throw nameTaken(name);
      if (row === 'engine-taken') throw await engineTakenMeanwhile(engineSlug ?? '');
      return appOf(await findApp(row.id));
    },

    updateApp: async (id, { name, url, schema, engineSlug }, by) => {
      const app = await findApp(id);
      // Before the deprecated schema import, so a refused link saves no version.
      await checkEngineLink(engineSlug, id);
      // The deprecated schema is saved with the change in one write: both or neither (Git Issue #71).
      let save: { version: SchemaVersionToSave; refusal: (write: RefusedSchemaVersionWrite) => Error } | undefined;
      if (schema !== undefined) {
        const latest = await versions.latestOf(id);
        const imported = importChecked(schema, latest?.definition ?? null);
        if (name !== undefined && (await repository.listApps()).some((other) => other.name === name && other.id !== id)) {
          throw nameTaken(name);
        }
        const planned = await versions.planSave(app, imported.definition, { source: 'import-upload', sourceUrl: null }, by, {
          check: imported.check,
        });
        if (!('same' in planned)) {
          const { row, suggested } = planned;
          const baseRevision = latest?.revision ?? null;
          save = {
            version: { row, baseRevision, options: { activationId: generateId() } },
            refusal: (write) => versions.saveRefusal(id, imported.definition, baseRevision, suggested, write),
          };
        }
      }
      const patch: AppPatch = {};
      if (name !== undefined) patch.name = name;
      if (url !== undefined) patch.url = url;
      if (engineSlug !== undefined && engineSlug !== app.engineSlug) patch.engineSlug = engineSlug;
      if (Object.keys(patch).length === 0 && save === undefined) return appOf(app);
      if (Object.keys(patch).length > 0) patch.updatedAt = now();
      const row = await repository.updateAppWithVersion(id, patch, save?.version);
      if (row === 'not-found') throw appNotFound(id);
      if (row === 'taken') throw nameTaken(name ?? '');
      if (row === 'engine-taken') throw await engineTakenMeanwhile(engineSlug ?? '');
      // Only a version is refused this way, so `save` is set.
      if ('outcome' in row) throw save?.refusal(row) ?? new Error(`A version write was refused without a version: ${row.outcome}`);
      return appOf(row);
    },

    reloadSchema: async (id, by) => {
      const app = await findApp(id);
      const { schema, schemaUrl } = await fetchOnce(fetchSchema, app.url);
      const latest = await versions.latestOf(id);
      const imported = importChecked(schema, latest?.definition ?? null);
      // A first version is activated with its save time as the fetch time (Git Issue #73).
      await versions.saveDefinition(app, imported.definition, latest?.revision ?? null, { source: 'import-app-url', sourceUrl: schemaUrl }, by, {
        check: imported.check,
      });
      return appOf(await findApp(id));
    },

    deleteApp: async (id) => {
      const outcome = await repository.deleteApp(id);
      if (outcome === 'not-found') throw appNotFound(id);
      if (outcome === 'in-use') throw new ConflictError(`App ${id} still has contents; delete them first`);
    },

    listContents: async (appId, langCode, base, { proposed = false } = {}) => {
      const app = await findApp(appId);
      const rows = await repository.listContents(appId, langCode);
      const ids = rows.map((r) => r.id);
      const [revisions, live, drafts] = await Promise.all([revisionsOf(appId), repository.liveContentVersions(ids), repository.listDrafts(ids)]);
      const staleness = await stalenessOf(rows.flatMap((row) => entriesOf(app, row, live.get(row.id) ?? [])));
      const contents = await Promise.all(
        rows.map(async (row) => {
          const own = live.get(row.id) ?? [];
          // Only a legacy (unversioned) content needs its document: does it hold references? (contract §6.6)
          const stored = own.length === 0 && app.activeSchemaId !== null ? await repository.findContent(row.id) : undefined;
          const holds = stored !== undefined && (await storedHoldsReferences(app, stored.data));
          return summaryView(app, revisions, row, own, holds, base, staleness, drafts.get(row.id) ?? []);
        }),
      );
      if (!proposed) return contents;
      const pendingOf = new Map<string, AppContentDraftSummaryRecord[]>();
      for (const d of await repository.listProposals(appId, langCode)) pendingOf.set(d.contentId, [...(pendingOf.get(d.contentId) ?? []), d]);
      const proposals = [...pendingOf.values()].map((pending) => proposalSummary(revisions, { pending }, base));
      return [...contents, ...proposals].sort(byContentName);
    },

    getContent: async (appId, contentId, base, schemaRevision, { draft = false } = {}) => {
      const proposal = await proposalOf(appId, contentId);
      if (proposal) {
        const app = await findApp(appId);
        if (!draft) throw new NotFoundError(`Content ${contentId} is a proposed document with no accepted version: read its draft with draft=true`);
        const target = await draftTargetOf(app, contentId, schemaRevision);
        return proposalView(app, proposal, base, await pendingDraftShown(contentId, target.id, target.revision));
      }
      const row = await findContent(appId, contentId);
      const app = await findApp(appId);
      if (draft) {
        // As for a live version: a revision the app does not have is a 404, like one without a draft.
        const target = await draftTargetOf(app, contentId, schemaRevision);
        return contentView(app, row, base, await pendingDraftShown(contentId, target.id, target.revision));
      }
      if (schemaRevision === undefined) return contentView(app, row, base, await defaultShown(app, contentId));
      const version = await repository.findSchemaVersion(appId, schemaRevision);
      const live = version && (await repository.liveContentVersion(contentId, version.id));
      if (!live) throw new NotFoundError(`Content ${contentId} has no version for schema revision ${String(schemaRevision)}`);
      return contentView(app, row, base, await repository.findContentVersion(contentId, live.id));
    },

    listContentVersions: async (appId, contentId) => {
      // A proposed document has drafts only (Git Issue #120).
      if (!(await proposalOf(appId, contentId))) await findContent(appId, contentId);
      const app = await findApp(appId);
      const revisions = await revisionsOf(appId);
      const versions = (await repository.listContentVersions(contentId)).map((v) => versionSummaryView(app, revisions, v, v.live));
      const drafts = (await draftsOf(contentId)).map((d) => draftSummaryView(app, revisions, d));
      return newestFirst(drafts, versions);
    },

    getContentVersion: async (appId, contentId, versionId) => {
      const proposed = await proposalOf(appId, contentId);
      const row = proposed ? undefined : await findContent(appId, contentId);
      const app = await findApp(appId);
      const found = row && (await repository.findContentVersion(contentId, versionId));
      if (!row || !found) {
        // A draft (Git Issue #120): its own table, never live, so no flags.
        const draft = await repository.findDraft(contentId, versionId);
        if (!draft) throw new NotFoundError(`Content ${contentId} has no version ${versionId}`);
        return { ...draftSummaryView(app, await revisionsOf(appId), draft), data: draft.data, referencesOutdated: false, outdatedReferences: [] };
      }
      const { data, resolved, live, ...rest } = found;
      const summary = { ...rest, hasSnapshot: resolved !== null };
      // Flags are computed for live versions only (contract §9).
      const outdated = live ? ((await stalenessOf(entriesOf(app, row, [summary]))).get(found.id) ?? []) : [];
      return {
        ...versionSummaryView(app, await revisionsOf(appId), summary, live),
        data,
        referencesOutdated: outdated.length > 0,
        outdatedReferences: outdated,
      };
    },

    resolveContent: async (appId, contentId, { schemaRevision }, by, base) => {
      const current = await findContent(appId, contentId);
      const app = await findApp(appId);
      const target = await targetOf(app, schemaRevision);
      if (!target) throw noSchemaYet(appId);
      if (isDraftWriter(by)) {
        // A token adopts nothing (Git Issue #120): a stored document (unversioned, or the previous release's edit) is
        // re-resolved as it is stored, else the live version for the target; either way into a draft.
        const stored = isPreviousReleaseEdit(current) || (await liveOf(contentId)).length === 0;
        const from = stored ? { id: null, data: current.data } : await repository.liveContentVersion(contentId, target.id);
        if (!from) throw versionMissing(contentId, target.revision);
        validateAgainst(target, from.data);
        const resolution = await resolve(target, from.data, current.langCode, base);
        const { version } = newVersion(current, target, from.data, resolution, from.id, now(), by.email);
        version.source = 're-resolve';
        return draftWritten(app, current, version, base);
      }
      // The previous release's last write (or a content it created) is adopted instead (contract §8.3.4).
      const adopted = await adoptBeforeWrite(app, current, base);
      if (adopted) return contentView(app, adopted, base, await defaultShown(app, contentId));
      const live = await repository.liveContentVersion(contentId, target.id);
      if (!live) throw versionMissing(contentId, target.revision);
      validateAgainst(target, live.data);
      const at = now();
      const { version, references } = newVersion(current, target, live.data, await resolve(target, live.data, current.langCode, base), live.id, at, by.email);
      version.source = 're-resolve';
      const stored = written(
        await repository.insertContentVersion(contentId, version, references, { updatedAt: at, updatedBy: by.email }),
        current,
        undefined,
        undefined,
      );
      return shownAfterWrite(app, stored, version.id, base);
    },

    prepareContentVersion: async (appId, contentId, { schemaRevision, fromVersionId }, base) => {
      const newest = (await proposalOf(appId, contentId))?.pending[0];
      // A proposed document (Git Issue #120) is copied from its draft: the newest pending one unless named.
      const draft = newest ? await repository.findDraft(contentId, newest.id) : undefined;
      const row = draft?.langCode ? { langCode: draft.langCode } : await findContent(appId, contentId);
      const app = await findApp(appId);
      const target = await targetOf(app, schemaRevision);
      if (!target) throw revisionUnknown(appId, schemaRevision);
      let source: { id: string | null; data: Record<string, unknown> };
      if (fromVersionId !== undefined) {
        const from = (await repository.findContentVersion(contentId, fromVersionId)) ?? (await repository.findDraft(contentId, fromVersionId));
        if (!from) throw contentVersionUnknown(fromVersionId);
        source = from;
      } else {
        const shown = draft ?? ('data' in row && !previousReleaseEditOf(row) ? await defaultShown(app, contentId) : undefined);
        // Unversioned, or an unadopted previous-release edit: the stored document (contract §8.3.2).
        source = shown ?? ('data' in row ? { id: null, data: row.data } : { id: null, data: {} });
      }
      const data = structuredClone(source.data);
      // As a save would check it (contract §6.5 steps 1–2), every problem listed; nothing is stored.
      const checked = validators.validate(
        { id: target.appId, activeSchemaId: target.id, schemaVersion: target.schemaVersion, schema: target.compiled },
        data,
        Number.POSITIVE_INFINITY,
      );
      let issues: PreparedContentVersion['issues'];
      if (!checked.valid) issues = checked.issues;
      else {
        const resolution = await resolveReferences(target.definition, data, row.langCode, base, projectReferences);
        issues = resolution.ok ? [] : resolution.issues;
      }
      return {
        schemaRevision: target.revision,
        schemaVersion: target.schemaVersion,
        basedOnVersionId: source.id,
        data,
        ok: issues.length === 0,
        issues,
      };
    },

    createContent: async (appId, { name, langCode, data, schemaRevision }, by, base) => {
      const app = await findApp(appId);
      if (!(await languageExists(langCode))) throw unknownLanguage(langCode);
      const target = await targetOf(app, schemaRevision);
      if (isSchemaless(app)) throw noSchemaYet(appId);
      const draft = isDraftWriter(by);
      // A legacy app has no versions, so a token's document could not wait as a draft (Git Issue #120).
      if (draft && !target) throw tokenRefused('A document of an app without schema versions');
      const at = now();
      const row: AppContentRecord = {
        id: generateId(),
        appId,
        name,
        langCode,
        schemaVersion: target?.schemaVersion ?? app.schemaVersion,
        data,
        createdAt: at,
        updatedAt: at,
        createdBy: by.email,
        updatedBy: by.email,
        syncedAt: null,
      };
      let first: { version: AppContentVersionRecord; references: NewReference[] } | undefined;
      if (target) {
        validateAgainst(target, data);
        first = newVersion(row, target, data, await resolve(target, data, langCode, base), null, at, by.email);
      } else {
        // A legacy app without any schema version: validated against its stored schema, no content version.
        validateDocument(app, data);
      }
      if (draft && first) {
        // A token's document is a proposed document: its draft and no content row, so nothing of it is served by this
        // image or the previous one, and nothing counts it as a content until an editor accepts it (Git Issue #120).
        const stored = await repository.insertDraft({ ...draftOf(first.version), name, langCode });
        if (stored === 'no-app' || stored === 'not-found') throw appNotFound(appId);
        if (stored === 'no-language') throw unknownLanguage(langCode);
        if (stored === 'taken') throw contentNameTaken(name, langCode);
        return proposalWritten(app, stored, base);
      }
      const inserted = await repository.insertContent(row, first);
      if (inserted === 'no-app') throw appNotFound(appId);
      if (inserted === 'no-language') throw unknownLanguage(langCode);
      if (inserted === 'taken') throw contentNameTaken(name, langCode);
      if ('referencesGone' in inserted) throw referencesGone(inserted);
      return first ? shownAfterWrite(app, inserted, first.version.id, base) : contentView(app, inserted, base, undefined);
    },

    updateContent: async (appId, contentId, input, by, base) => {
      const proposal = await proposalOf(appId, contentId);
      if (proposal) return updateProposal(await findApp(appId), contentId, proposal, input, by, base);
      const { name, langCode, data, schemaRevision, basedOnVersionId } = input;
      let current = await findContent(appId, contentId);
      const app = await findApp(appId);
      const languageChanged = langCode !== undefined && langCode !== current.langCode;
      const draft = isDraftWriter(by);
      // A language change moves the live document; a legacy app has no versions to hold a draft (Git Issue #120).
      if (draft && languageChanged) throw tokenRefused("Moving a document to another language");
      if (draft && data !== undefined && app.activeSchemaId === null) throw tokenRefused('A change to a document of an app without schema versions');
      if (data === undefined && !languageChanged && (schemaRevision !== undefined || basedOnVersionId !== undefined)) {
        const message = 'schemaRevision and basedOnVersionId need data (or a language change)';
        throw new ValidationError(message, [{ path: ['data'], message }]);
      }
      if (languageChanged && !(await languageExists(langCode))) throw unknownLanguage(langCode);
      const resultingLanguage = langCode ?? current.langCode;
      const at = now();

      if (app.activeSchemaId === null) {
        // A legacy app without any schema version: the stored schema, no content version (as before spec 017).
        if (schemaRevision !== undefined) throw revisionUnknown(appId, schemaRevision);
        const document = data ?? current.data;
        validateDocument(app, document);
        const patch: AppContentPatch = { schemaVersion: app.schemaVersion, updatedAt: at, updatedBy: by.email };
        if (name !== undefined) patch.name = name;
        if (langCode !== undefined) patch.langCode = langCode;
        if (data !== undefined) patch.data = data;
        return contentView(app, written(await repository.updateContent(contentId, patch), current, name, langCode), base, undefined);
      }

      // Every check the previous release's last write cannot change runs before that write is adopted, so a refused
      // write adopts nothing (Git Issue #71). The adoption changes neither the name nor the language; the repository
      // still checks both at the write.
      const resultingName = name ?? current.name;
      if ((name !== undefined && name !== current.name) || languageChanged) {
        const others = await repository.listContents(appId, resultingLanguage);
        if (others.some((other) => other.name === resultingName && other.id !== contentId)) throw contentNameTaken(resultingName, resultingLanguage);
      }
      let target: AppSchemaVersionRecord | undefined;
      let checked: { document: Record<string, unknown>; resolution: Extract<Resolution, { ok: true }> } | undefined;
      if (data !== undefined || languageChanged) {
        target = await targetOf(app, schemaRevision);
        if (!target) throw revisionUnknown(appId, schemaRevision ?? 0);
        await checkBasedOn(contentId, basedOnVersionId);
        if (data !== undefined) {
          validateAgainst(target, data);
          checked = { document: data, resolution: await resolve(target, data, resultingLanguage, base) };
        }
      }

      // A write of this release never overwrites the previous release's last write unseen: it is adopted first. A
      // token's write adopts nothing (Git Issue #120): adopting makes a live version, which only a person may.
      if (!draft) current = (await adoptBeforeWrite(app, current, base)) ?? current;

      const patch: ContentVersionPatch = { updatedAt: at, updatedBy: by.email };
      if (name !== undefined) patch.name = name;
      if (langCode !== undefined) patch.langCode = langCode;

      if (draft && checked !== undefined && target !== undefined) {
        // A token's data change waits as a draft; its rename (a CMS row, not in the served document) is applied.
        const renamed = name === undefined ? current : written(await repository.updateContent(contentId, tokenPatch(current, patch)), current, name, undefined);
        const { version } = newVersion(renamed, target, checked.document, checked.resolution, basedOnVersionId ?? null, at, by.email);
        return draftWritten(app, renamed, version, base);
      }

      if (target === undefined) {
        // A rename creates no content version (A18); an empty patch changes nothing.
        const renamed =
          name === undefined && langCode === undefined
            ? current
            : written(await repository.updateContent(contentId, draft ? tokenPatch(current, patch) : patch), current, name, langCode);
        return contentView(app, renamed, base, await defaultShown(app, contentId));
      }

      let basedOn = basedOnVersionId ?? null;
      if (checked === undefined) {
        // A language change alone: the target's live version again (after the adoption, which may create or replace
        // it), its references re-checked in the new language.
        const live = await repository.liveContentVersion(contentId, target.id);
        if (!live) throw versionMissing(contentId, target.revision);
        basedOn ??= live.id;
        checked = { document: live.data, resolution: await resolve(target, live.data, resultingLanguage, base) };
      }
      const { version, references } = newVersion(current, target, checked.document, checked.resolution, basedOn, at, by.email);
      const stored = written(await repository.insertContentVersion(contentId, version, references, patch), current, name, langCode);
      return shownAfterWrite(app, stored, version.id, base);
    },

    deleteContent: async (appId, contentId, by) => {
      if (await proposalOf(appId, contentId)) {
        // A proposed document: its drafts are all there is of it (Git Issue #120).
        if ((await repository.deleteProposal(contentId)) === 'not-found') throw contentNotFound(contentId);
        return;
      }
      await findContent(appId, contentId);
      // A document with a content row is served (a live version, or its stored document as legacy): a person deletes it.
      if (isDraftWriter(by)) throw tokenRefused('Deleting a document the game may be served');
      if ((await repository.deleteContent(contentId)) === 'not-found') throw contentNotFound(contentId);
    },

    acceptDraft: async (appId, contentId, versionId, by, base) => {
      if (await proposalOf(appId, contentId)) return acceptProposal(await findApp(appId), contentId, versionId, by, base);
      let current = await findContent(appId, contentId);
      const app = await findApp(appId);
      const draft = await pendingDraftOf(contentId, versionId);
      const target = await repository.findSchemaVersionById(draft.schemaId);
      if (!target) throw new NotFoundError(`The schema version of draft ${versionId} is gone`);
      // Checked again: a referenced item may be gone since the draft was written.
      validateAgainst(target, draft.data);
      const resolution = await resolve(target, draft.data, current.langCode, base);
      current = (await adoptBeforeWrite(app, current, base)) ?? current;
      const at = now();
      const { version, references } = newVersion(current, target, draft.data, resolution, draft.id, at, by);
      version.source = 'accepted';
      const stored = await repository.acceptDraft(contentId, draft.id, version, references, { updatedAt: at, updatedBy: by }, { by, at });
      if (stored === 'not-pending') throw notPending(versionId);
      if (stored === 'no-app') throw appNotFound(appId);
      return shownAfterWrite(app, written(stored, current, undefined, undefined), version.id, base);
    },

    discardDraft: async (appId, contentId, versionId, by) => {
      if (!(await proposalOf(appId, contentId))) await findContent(appId, contentId);
      const app = await findApp(appId);
      await pendingDraftOf(contentId, versionId);
      const outcome = await repository.discardDraft(contentId, versionId, { by, at: now() });
      if (outcome === 'not-found') throw new NotFoundError(`Content ${contentId} has no version ${versionId}`);
      if (outcome === 'not-pending') throw notPending(versionId);
      return draftSummaryView(app, await revisionsOf(appId), outcome);
    },

    createLanguageVersion: async (appId, contentId, { langCode, name, schemaRevision, dryRun = false, choices = [] }, by, base) => {
      // A proposed document is not a document of the app (Git Issue #120): it has no version to copy.
      if (await proposalOf(appId, contentId)) throw contentNotFound(contentId);
      const source = await findContent(appId, contentId);
      const app = await findApp(appId);
      if (langCode === source.langCode) {
        const message = `The target language must differ from the source document's language "${source.langCode}"`;
        throw new ValidationError(message, [{ path: ['langCode'], message }]);
      }
      if (!(await languageExists(langCode))) throw unknownLanguage(langCode);
      const target = await targetOf(app, schemaRevision);
      // A legacy app has no schema version, so no version to copy.
      if (!target) throw versionMissing(contentId, schemaRevision ?? 0);
      const live = await repository.liveContentVersion(contentId, target.id);
      if (!live) throw versionMissing(contentId, target.revision);

      // Fill each reference: the caller's choice first, else the target language's match (never through a key with a
      // collision suffix, which needs a choice).
      const refs = collectReferences(target.definition, live.data);
      const chosen = new Map(choices.map((c) => [referenceKeyOf({ type: c.type, id: c.sourceId }), c.targetId]));
      const toMatch = [...new Map(refs.map((r) => [referenceKeyOf(r), { type: r.type, id: r.id }])).values()];
      const matches = toMatch.length === 0 ? new Map<string, ReferenceMatch>() : await matchReferences(source.langCode, langCode, toMatch, chosen);
      const replacements: { path: string; value: unknown }[] = [];
      const matched: MatchedReference[] = [];
      const missing: MissingReference[] = [];
      const needsChoice: ChoiceNeeded[] = [];
      for (const ref of refs) {
        const match = matches.get(referenceKeyOf(ref)) ?? { missing: true, label: null };
        const at = { path: ref.path, type: ref.type, sourceId: ref.id };
        if ('id' in match) {
          matched.push({ ...at, targetId: match.id, label: match.label, targetLabel: match.targetLabel, chosen: match.chosen });
          replacements.push({ path: ref.path, value: { type: ref.type, id: match.id } });
        } else if ('choose' in match) needsChoice.push({ ...at, label: match.label, candidates: match.candidates });
        else missing.push({ ...at, label: match.label });
      }
      // The target: the target language's document of that name, else its proposed document of that name; the draft
      // it has waiting for review for the revision is named, as creating supersedes it.
      const targetName = name ?? source.name;
      const existing = (await repository.listContents(appId, langCode)).find((c) => c.name === targetName);
      const proposed = existing ? [] : (await repository.listProposals(appId, langCode)).filter((d) => d.name === targetName);
      const proposalId = proposed[0]?.contentId;
      const pending = (existing ? await draftsOf(existing.id) : proposed.filter((d) => d.contentId === proposalId)).find(
        (d) => d.status === 'pending' && d.schemaId === target.id,
      );
      const pendingDraft = pending ? { id: pending.id, createdBy: pending.createdBy, createdAt: pending.createdAt.toISOString(), source: pending.source as ContentVersionSummary['source'] } : null;
      const resultOf = (content: AppContent | null): LanguageVersionResult => ({
        sourceContentId: contentId,
        sourceVersionId: live.id,
        langCode,
        name: targetName,
        schemaRevision: target.revision,
        schemaVersion: target.schemaVersion,
        references: refs.length,
        filled: matched.length,
        matched,
        missing,
        missingByType: Object.fromEntries(REFERENCE_KINDS.map((kind) => [kind, missing.filter((m) => m.type === kind).length])) as Record<ReferenceKind, number>,
        needsChoice,
        ready: missing.length === 0 && needsChoice.length === 0,
        dryRun,
        pendingDraft,
        supersededDraftId: content === null ? null : (pendingDraft?.id ?? null),
        content,
      });
      if (missing.length > 0 || needsChoice.length > 0) return resultOf(null);

      // Checked as any save is, in the target language (a wrong choice is refused here).
      const filled = replaceAt(live.data, replacements);
      validateAgainst(target, filled);
      const resolution = await resolve(target, filled, langCode, base);
      if (dryRun) return resultOf(null);

      // Always a draft (decided 11 Dec 2026): of the target language's document of that name, else a proposed one.
      const at = now();
      if (existing) {
        const row = await findContent(appId, existing.id);
        const basedOn = (await repository.liveContentVersion(row.id, target.id))?.id ?? null;
        const { version } = newVersion(row, target, filled, resolution, basedOn, at, by.email);
        version.source = 'generated';
        return resultOf(await draftWritten(app, row, version, base));
      }
      const { version } = newVersion({ id: proposalId ?? generateId(), appId }, target, filled, resolution, null, at, by.email);
      version.source = 'generated';
      const stored = await repository.insertDraft({ ...draftOf(version), name: targetName, langCode });
      if (stored === 'no-app' || stored === 'not-found') throw appNotFound(appId);
      if (stored === 'no-language') throw unknownLanguage(langCode);
      if (stored === 'taken') throw contentNameTaken(targetName, langCode);
      return resultOf(await proposalWritten(app, stored, base));
    },

    publicDocument: async (contentId) => {
      const row = await repository.findContent(contentId);
      if (!row && (await draftsOf(contentId)).some((d) => d.status === 'pending' && d.name !== null)) {
        // A proposed document (Git Issue #120): nothing of it is served until an editor accepts a draft of it.
        throw new CodedConflictError('CONTENT_VERSION_MISSING', `Content ${contentId} is a proposed document: no editor has accepted a draft of it yet`);
      }
      const app = row ? await repository.findApp(row.appId) : undefined;
      if (!row || !app) throw contentNotFound(contentId);
      const live = (await repository.liveContentVersions([row.id])).get(row.id) ?? [];
      const versioned = live.length > 0;
      const summary = servedVersionOf(live, app.activeSchemaId);
      const served = summary ? await repository.liveContentVersion(row.id, summary.schemaId) : undefined;
      const active = !versioned && app.activeSchemaId !== null ? await repository.findSchemaVersionById(app.activeSchemaId) : undefined;
      const status = publicStatusOf({
        versioned,
        served: served && { hasReferences: served.hasReferences, resolved: served.resolved !== null },
        storedHoldsReferences: active !== undefined && holdsReferences(active.definition, row.data),
      });
      switch (status) {
        case 'served':
          if (!served) throw contentNotFound(contentId);
          return { document: servedDocumentOf(served), schemaVersion: served.schemaVersion };
        case 'legacy':
          return { document: row.data, schemaVersion: null };
        case 'missing-version':
          throw new CodedConflictError(
            'CONTENT_VERSION_MISSING',
            `Content ${contentId} has no version for the active schema version ${app.schemaVersion}`,
          );
        case 'not-resolved':
          throw new CodedConflictError(
            'CONTENT_NOT_RESOLVED',
            `Content ${contentId} has references that were never resolved; an editor must re-resolve it`,
          );
      }
    },

    currentDocument: async (contentId) => {
      const row = await repository.findContent(contentId);
      const app = row && (await repository.findApp(row.appId));
      if (!row || !app) throw contentNotFound(contentId);
      const schema = app.activeSchemaId === null ? undefined : await repository.findSchemaVersionById(app.activeSchemaId);
      const served = schema && (await repository.liveContentVersion(contentId, schema.id));
      if (!served) {
        throw new CodedConflictError('CONTENT_VERSION_MISSING', `Content ${contentId} has no version for the active schema version ${app.schemaVersion}`);
      }
      const { resolved } = await resolve(schema, served.data, row.langCode, '');
      return { document: resolved ?? served.data, schemaVersion: served.schemaVersion };
    },

    playableContents: async (engineSlug, langCode) => {
      const app = await repository.findAppByEngine(engineSlug);
      if (!app) return [];
      const rows = await repository.listContents(app.id, langCode);
      const live = await repository.liveContentVersions(rows.map(({ id }) => id));
      return rows.filter(({ id }) => servedVersionOf(live.get(id) ?? [], app.activeSchemaId) !== undefined).map(({ id, name }) => ({ id, name }));
    },
  };
}
