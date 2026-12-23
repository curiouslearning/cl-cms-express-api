// Schema versions of apps (spec 017, contract §8.1): reading, checking, importing and saving versions. Saving never
// activates a version, except an app's first.
import { randomUUID } from 'node:crypto';
import type { Credential } from '@/shared/auth/auth';
import { CodedConflictError, ForbiddenError, NotFoundError, UnprocessableEntityError } from '@/shared/http/errors';
import { checkDefinition, type DefinitionCheck } from './apps.compile';
import { problem, type Definition, type Problem } from './apps.definition';
import { importJsonSchema } from './apps.import';
import type {
  AppRecord,
  BlockingContentRecord,
  AppSchemaVersionRecord,
  AppsRepository,
  NewSchemaVersion,
  SchemaVersionSummaryRecord,
  SchemaVersionWrite,
} from './apps.repository';
import { SchemaFetchError, schemaUrlOf, type SchemaFetcher } from './apps.schema-fetcher';
import type {
  ActivationReadiness,
  BlockingContent,
  CheckResult,
  ImportResult,
  SchemaActivation,
  SchemaStatus,
  SchemaVersion,
  SchemaVersionSource,
  SchemaVersionSummary,
} from './apps.types';
import type { ImportSchemaInput, SaveSchemaVersionInput } from './apps.validation';
import { mirrorSchemaOf } from './apps.mirror';
import { canonicalJson, compareVersions } from './apps.versioning';

export interface SchemaVersionsServiceDeps {
  repository: AppsRepository;
  /** One-time fetch of `<app url>/content-schema.json` for an import from the app URL (contract v2 §4). */
  fetchSchema: SchemaFetcher;
  now?: () => Date;
  generateId?: () => string;
}

/** A save's result: `created` false when the definition equals the latest version's (nothing saved, 200). */
export interface SavedVersion {
  created: boolean;
  version: SchemaVersion;
}

/** A save's plan (Git Issue #71): nothing to save (the latest version again), or the checked row of a new version. */
export type PlannedSave = { same: SchemaVersion } | { row: NewSchemaVersion; suggested: string };

/** Where a saved version comes from. */
export interface VersionProvenance {
  source: SchemaVersionSource;
  sourceUrl: string | null;
}

/** What an app response needs about its schema (contract §8.2). */
export interface SchemaState {
  schemaRevision: number | null;
  latestSchemaRevision: number | null;
  schemaStatus: SchemaStatus;
  /** Only when `needs-import`. */
  schemaProblems?: Problem[];
  /** What `App.schema` shows: the active version's full compiled schema, unless `apps.schema` was rewritten. */
  schema?: Record<string, unknown>;
}

export interface SchemaVersionsService {
  /** The active version; 404 for an unknown app or one without a version. */
  getActive: (appId: string) => Promise<SchemaVersion>;
  /** Newest first; 404 for an unknown app. */
  list: (appId: string) => Promise<SchemaVersionSummary[]>;
  get: (appId: string, revision: number) => Promise<SchemaVersion>;
  /** Checks a definition against the app's latest version; stores nothing, never 422. */
  check: (appId: string, definition: Definition) => Promise<CheckResult>;
  /** Imports a JSON Schema (uploaded, or fetched once from the app URL) and checks it; stores nothing. */
  importSchema: (appId: string, input: ImportSchemaInput) => Promise<ImportResult>;
  /**
   * Saves a new version (contract §3.4 "Rules on save"); `by` = the caller's email. A caller without a session (an MCP
   * token) never saves a first version (`baseRevision` null), which is active at once: 403 (Git Issue #83).
   */
  save: (appId: string, input: SaveSchemaVersionInput, by: string, credential: Credential) => Promise<SavedVersion>;
  /**
   * Saves a checked definition as a version, with its provenance (the builder's save, the deprecated paths, the
   * start-up import); throws the save's 409/422 errors. A first version is activated with its fetch time, unless
   * `options.schemaFetchedAt` gives one (the start-up sync keeps a legacy app's).
   */
  saveDefinition: (
    app: AppRecord,
    definition: Definition,
    baseRevision: number | null,
    provenance: VersionProvenance,
    by: string,
    options?: { schemaFetchedAt?: Date | null; check?: DefinitionCheck },
  ) => Promise<SavedVersion>;
  /**
   * A save without its write (Git Issue #71: the deprecated app PATCH writes the version with the app's change): `same`
   * when the definition equals the latest version's (rule 1), else the checked row. Throws the 422.
   */
  planSave: (
    app: AppRecord,
    definition: Definition,
    provenance: VersionProvenance,
    by: string,
    options?: { check?: DefinitionCheck },
  ) => Promise<PlannedSave>;
  /** The 404 or 409 a save answers for a refused version write (Git Issue #71). */
  saveRefusal: (
    appId: string,
    definition: Definition,
    baseRevision: number | null,
    suggested: string,
    write: Exclude<SchemaVersionWrite, { outcome: 'inserted' }>,
  ) => Error;
  /**
   * Activates a version (contract §8.1a): 200 the version (already active: nothing recorded); 409 ACTIVATION_BLOCKED
   * listing every blocking content; 404 unknown app or revision. `by` = the admin's email.
   */
  activate: (appId: string, revision: number, by: string) => Promise<SchemaVersion>;
  /** The contents that block activating a version (404 unknown app or revision). */
  readiness: (appId: string, revision: number) => Promise<ActivationReadiness>;
  /** The app's activations, newest first (404 unknown app). */
  activations: (appId: string) => Promise<SchemaActivation[]>;
  /**
   * The row of a new app's first version from a checked definition (`check.ok`), for the atomic insert of the app
   * with it (`AppsRepository.insertApp`).
   */
  firstVersionRow: (appId: string, definition: Definition, check: DefinitionCheck, provenance: VersionProvenance, by: string) => NewSchemaVersion;
  /** The app's latest version, if any. */
  latestOf: (appId: string) => Promise<AppSchemaVersionRecord | undefined>;
  /** The schema fields of app responses, for one app. */
  stateOf: (app: AppRecord) => Promise<SchemaState>;
  /** The schema fields of app responses, for every app (one read). */
  statesOf: (apps: readonly AppRecord[]) => Promise<Map<string, SchemaState>>;
}

const appNotFound = (id: string) => new NotFoundError(`App ${id} not found`);
const revisionNotFound = (appId: string, revision: number) => new NotFoundError(`App ${appId} has no schema revision ${String(revision)}`);

const toBlocking = ({ contentId, name, langCode, reason }: BlockingContentRecord): BlockingContent => ({ contentId, name, langCode, reason });

const toSummary = (row: SchemaVersionSummaryRecord): SchemaVersionSummary => ({
  id: row.id,
  appId: row.appId,
  revision: row.revision,
  schemaVersion: row.schemaVersion,
  source: row.source as SchemaVersionSource,
  sourceUrl: row.sourceUrl,
  createdAt: row.createdAt.toISOString(),
  createdBy: row.createdBy,
  contentCount: row.contentCount,
  missingContentCount: row.missingContentCount,
  active: row.active,
  latest: row.latest,
});

const toVersion = (record: AppSchemaVersionRecord, summary: SchemaVersionSummaryRecord): SchemaVersion => ({
  ...toSummary(summary),
  definition: record.definition,
  compiled: record.compiled,
  publicSchema: record.publicSchema,
  warnings: record.warnings,
  versionSuggestion: record.versionSuggestion,
});

const toCheckResult = (check: DefinitionCheck): CheckResult => ({
  ok: check.ok,
  errors: check.errors,
  warnings: check.warnings,
  compiled: check.compiled,
  publicSchema: check.publicSchema,
  versionSuggestion: check.versionSuggestion,
});

/** A definition without its version string never differs from itself by key order. */
const sameDefinition = (a: Definition, b: Definition): boolean => canonicalJson(a) === canonicalJson(b);

/**
 * `apps.schema_fetched_at` while a version is in force (Git Issue #73): its save time when it was fetched from the
 * app's URL, else null (uploaded, built, or a legacy version).
 */
const fetchedAtOf = (version: Pick<AppSchemaVersionRecord, 'source' | 'createdAt'>): Date | null =>
  version.source === 'import-app-url' ? version.createdAt : null;

/** Why a stored legacy schema cannot become a version: the import's refusal or the check's errors. */
export function legacyProblems(schema: Record<string, unknown>): Problem[] {
  const imported = importJsonSchema(schema);
  if (!imported.ok) return [problem('IMPORT_FAILED', 'error', `The stored schema cannot be imported: ${imported.reason}`)];
  return checkDefinition(imported.definition).errors;
}

/** An app created without a schema (no version, nothing to import): its stored `schemaVersion` is empty. */
export const isSchemaless = (app: Pick<AppRecord, 'activeSchemaId' | 'schemaVersion'>): boolean =>
  app.activeSchemaId === null && app.schemaVersion === '';

/** Why a token's save of an app's first version is refused (Git Issue #83). */
export const FIRST_VERSION_NEEDS_A_PERSON =
  "An app's first schema version is active at once, so an admin signed in to the CMS saves it; a token saves later versions, which stay inactive";

/** The problem of an app created without a schema (it needs a first version, built or imported). */
export const schemaMissingProblem = (): Problem =>
  problem('SCHEMA_MISSING', 'error', 'The app has no schema yet: save a first version in the builder or import one');

/** Whether `apps.schema` is not the active version's compiled schema (the previous release wrote it). */
/**
 * Whether `apps.schema` is not the active version's: neither its mirror (T022) nor its full compiled schema (written
 * before the mirror dropped `x-cms-ref`). Otherwise the previous release wrote it.
 */
export const schemaDiffers = (app: AppRecord, compiled: Record<string, unknown>): boolean => {
  const stored = canonicalJson(app.schema);
  return stored !== canonicalJson(mirrorSchemaOf(compiled)) && stored !== canonicalJson(compiled);
};

/**
 * Why a schema written into `apps.schema` by the previous release cannot become a new version of an app that has
 * versions (contract §8.2 `needs-import`): it does not import, has errors, or its version string is taken or not
 * greater than the latest version's. Empty when it can (the next start-up imports it).
 */
export function writtenSchemaProblems(schema: Record<string, unknown>, versions: readonly SchemaVersionSummaryRecord[]): Problem[] {
  const problems = legacyProblems(schema);
  if (problems.length > 0) return problems;
  const imported = importJsonSchema(schema);
  if (!imported.ok) return [];
  const version = imported.definition.schemaVersion;
  const taken = versions.find((v) => v.schemaVersion === version);
  if (taken) {
    return [problem('SCHEMA_VERSION_TAKEN', 'error', `Revision ${String(taken.revision)} already has the schema version ${version}`)];
  }
  const latest = versions[0];
  if (latest && compareVersions(version, latest.schemaVersion) <= 0) {
    return [problem('SCHEMA_VERSION_NOT_GREATER', 'error', `The schema version ${version} is not greater than the latest version ${latest.schemaVersion}`)];
  }
  return [];
}

export function createSchemaVersionsService({
  repository,
  fetchSchema,
  now = () => new Date(),
  generateId = randomUUID,
}: SchemaVersionsServiceDeps): SchemaVersionsService {
  const findApp = async (id: string): Promise<AppRecord> => {
    const row = await repository.findApp(id);
    if (!row) throw appNotFound(id);
    return row;
  };

  /** The version with its list fields (active, latest, counts). */
  const withSummary = async (record: AppSchemaVersionRecord): Promise<SchemaVersion> => {
    const summary = (await repository.listSchemaVersions(record.appId)).find((v) => v.id === record.id);
    if (!summary) throw new NotFoundError(`Schema version ${record.id} not found`);
    return toVersion(record, summary);
  };

  const latestOf = async (appId: string): Promise<AppSchemaVersionRecord | undefined> => {
    const newest = (await repository.listSchemaVersions(appId))[0];
    return newest === undefined ? undefined : repository.findSchemaVersionById(newest.id);
  };

  const versionRow = (
    appId: string,
    definition: Definition,
    check: DefinitionCheck & { compiled: Record<string, unknown>; publicSchema: Record<string, unknown> },
    provenance: VersionProvenance,
    by: string,
  ): NewSchemaVersion => ({
    id: generateId(),
    appId,
    schemaVersion: definition.schemaVersion,
    definition,
    compiled: check.compiled,
    publicSchema: check.publicSchema,
    warnings: check.warnings,
    versionSuggestion: check.versionSuggestion,
    source: provenance.source,
    sourceUrl: provenance.sourceUrl,
    createdAt: now(),
    createdBy: by,
  });

  const firstVersionRow: SchemaVersionsService['firstVersionRow'] = (appId, definition, check, provenance, by) => {
    if (!check.ok || !check.compiled || !check.publicSchema) throw new Error('A first version needs a checked definition');
    return versionRow(appId, definition, { ...check, compiled: check.compiled, publicSchema: check.publicSchema }, provenance, by);
  };

  const planSave: SchemaVersionsService['planSave'] = async (app, definition, provenance, by, options = {}) => {
    const latest = await latestOf(app.id);
    // Rule 1: the latest version again is no new version.
    if (latest && latest.schemaVersion === definition.schemaVersion && sameDefinition(latest.definition, definition)) {
      return { same: await withSummary(latest) };
    }
    const check = options.check ?? checkDefinition(definition, latest?.definition ?? null);
    if (!check.ok || !check.compiled || !check.publicSchema) {
      throw new UnprocessableEntityError(
        'SCHEMA_DEFINITION_INVALID',
        `The definition has ${String(check.errors.length)} error${check.errors.length === 1 ? '' : 's'}`,
        { errors: check.errors, warnings: check.warnings, versionSuggestion: check.versionSuggestion },
      );
    }
    return {
      row: versionRow(app.id, definition, { ...check, compiled: check.compiled, publicSchema: check.publicSchema }, provenance, by),
      suggested: check.versionSuggestion.suggested,
    };
  };

  const saveRefusal: SchemaVersionsService['saveRefusal'] = (appId, definition, baseRevision, suggested, write) => {
    switch (write.outcome) {
      case 'not-found':
        return appNotFound(appId);
      case 'conflict':
        return new CodedConflictError(
          'SCHEMA_REVISION_CONFLICT',
          `The latest revision is ${write.latestRevision === null ? 'none' : String(write.latestRevision)}, not ${baseRevision === null ? 'none' : String(baseRevision)}: reload the latest version and save again`,
          { latestRevision: write.latestRevision },
        );
      case 'version-taken':
        return new CodedConflictError('SCHEMA_VERSION_TAKEN', `Revision ${String(write.revision)} already has the schema version ${definition.schemaVersion}`, {
          revision: write.revision,
        });
      case 'version-not-greater':
        return new CodedConflictError(
          'SCHEMA_VERSION_NOT_GREATER',
          `The schema version ${definition.schemaVersion} is not greater than the latest version ${write.latestSchemaVersion} (suggested: ${suggested})`,
          { latestSchemaVersion: write.latestSchemaVersion, suggested: suggested },
        );
    }
  };

  const saveDefinition: SchemaVersionsService['saveDefinition'] = async (app, definition, baseRevision, provenance, by, options = {}) => {
    const planned = await planSave(app, definition, provenance, by, options);
    if ('same' in planned) return { created: false, version: planned.same };
    const { row } = planned;
    const write = await repository.insertSchemaVersion(row, baseRevision, {
      activationId: generateId(),
      schemaFetchedAt: options.schemaFetchedAt === undefined ? fetchedAtOf(row) : options.schemaFetchedAt,
    });
    switch (write.outcome) {
      case 'inserted':
        return { created: true, version: await withSummary(write.version) };
      default:
        throw saveRefusal(app.id, definition, baseRevision, planned.suggested, write);
    }
  };

  /**
   * The schema fields of an app response (contract §8.2): `needs-import` when the app has no version and no importable
   * schema (or no schema at all), or when `apps.schema` was rewritten by the previous release and cannot become a
   * version; `schemaProblems` says why.
   */
  const stateFrom = async (app: AppRecord, heads: { activeRevision: number | null; latestRevision: number } | undefined): Promise<SchemaState> => {
    const needsImport = (problems: Problem[]): Partial<SchemaState> =>
      problems.length === 0 ? { schemaStatus: 'current' } : { schemaStatus: 'needs-import', schemaProblems: problems };
    if (heads === undefined) {
      const problems = isSchemaless(app) ? [schemaMissingProblem()] : legacyProblems(app.schema);
      return { schemaRevision: null, latestSchemaRevision: null, schemaStatus: 'current', ...needsImport(problems) };
    }
    const state: SchemaState = { schemaRevision: heads.activeRevision, latestSchemaRevision: heads.latestRevision, schemaStatus: 'current' };
    const active = app.activeSchemaId === null ? undefined : await repository.findSchemaVersionById(app.activeSchemaId);
    if (!active) return state;
    if (!schemaDiffers(app, active.compiled)) return { ...state, schema: active.compiled };
    return { ...state, ...needsImport(writtenSchemaProblems(app.schema, await repository.listSchemaVersions(app.id))) };
  };

  return {
    getActive: async (appId) => {
      const app = await findApp(appId);
      const active = app.activeSchemaId === null ? undefined : await repository.findSchemaVersionById(app.activeSchemaId);
      if (!active) throw new NotFoundError(`App ${appId} has no schema version yet`);
      return withSummary(active);
    },

    list: async (appId) => {
      await findApp(appId);
      return (await repository.listSchemaVersions(appId)).map(toSummary);
    },

    get: async (appId, revision) => {
      await findApp(appId);
      const version = await repository.findSchemaVersion(appId, revision);
      if (!version) throw revisionNotFound(appId, revision);
      return withSummary(version);
    },

    activate: async (appId, revision, by) => {
      await findApp(appId);
      const version = await repository.findSchemaVersion(appId, revision);
      if (!version) throw revisionNotFound(appId, revision);
      const write = await repository.activateSchemaVersion(appId, version.id, {
        activationId: generateId(),
        by,
        at: now(),
        schemaFetchedAt: fetchedAtOf(version),
      });
      switch (write.outcome) {
        case 'not-found':
          throw appNotFound(appId);
        case 'blocked':
          throw new CodedConflictError(
            'ACTIVATION_BLOCKED',
            `Revision ${String(revision)} cannot be activated: ${String(write.blocking.length)} content${write.blocking.length === 1 ? ' has' : 's have'} no version for it or an unadopted edit`,
            { revision, blocking: write.blocking.map(toBlocking) },
          );
        case 'already-active':
        case 'activated':
          return withSummary(version);
      }
    },

    readiness: async (appId, revision) => {
      const app = await findApp(appId);
      const version = await repository.findSchemaVersion(appId, revision);
      if (!version) throw revisionNotFound(appId, revision);
      const blocking = (await repository.readiness(appId, version.id)).map(toBlocking);
      return { revision, active: app.activeSchemaId === version.id, ready: blocking.length === 0, blocking };
    },

    activations: async (appId) => {
      await findApp(appId);
      const versions = await repository.listSchemaVersions(appId);
      const revisionOf = (id: string | null): number | null => (id === null ? null : (versions.find((v) => v.id === id)?.revision ?? null));
      return (await repository.listActivations(appId)).map((a) => ({
        id: a.id,
        appId: a.appId,
        revision: a.revision,
        schemaVersion: versions.find((v) => v.id === a.schemaId)?.schemaVersion ?? '',
        previousRevision: revisionOf(a.previousSchemaId),
        activatedAt: a.activatedAt.toISOString(),
        activatedBy: a.activatedBy,
      }));
    },

    check: async (appId, definition) => {
      await findApp(appId);
      const latest = await latestOf(appId);
      return toCheckResult(checkDefinition(definition, latest?.definition ?? null));
    },

    importSchema: async (appId, input) => {
      const app = await findApp(appId);
      let schema: Record<string, unknown>;
      let provenance: VersionProvenance;
      if (input.from === 'upload') {
        schema = input.schema;
        provenance = { source: 'import-upload', sourceUrl: null };
      } else {
        const schemaUrl = schemaUrlOf(app.url);
        try {
          schema = await fetchSchema(schemaUrl);
        } catch (error: unknown) {
          if (!(error instanceof SchemaFetchError)) throw error;
          throw new UnprocessableEntityError('SCHEMA_FETCH_FAILED', `Could not fetch the app schema from ${schemaUrl}: ${error.reason}`);
        }
        provenance = { source: 'import-app-url', sourceUrl: schemaUrl };
      }
      const imported = importJsonSchema(schema);
      if (!imported.ok) throw new UnprocessableEntityError('IMPORT_FAILED', `The schema cannot be imported: ${imported.reason}`);
      const latest = await latestOf(appId);
      const check = checkDefinition(imported.definition, latest?.definition ?? null);
      return {
        ...toCheckResult(check),
        warnings: [...imported.warnings, ...check.warnings],
        definition: imported.definition,
        source: provenance.source === 'import-app-url' ? 'import-app-url' : 'import-upload',
        sourceUrl: provenance.sourceUrl,
      };
    },

    save: async (appId, { definition, baseRevision, importedFrom }, by, credential) => {
      const app = await findApp(appId);
      // Only a person makes a schema version active (Git Issue #83). A save from no revision can only store a first
      // version, which the insert activates; from a revision it is never a first one (the insert checks the latest).
      if (credential !== 'session' && baseRevision === null) throw new ForbiddenError(FIRST_VERSION_NEEDS_A_PERSON);
      const provenance: VersionProvenance =
        importedFrom === undefined
          ? { source: 'builder', sourceUrl: null }
          : { source: importedFrom.source, sourceUrl: importedFrom.source === 'import-app-url' ? (importedFrom.sourceUrl ?? null) : null };
      return saveDefinition(app, definition, baseRevision, provenance, by);
    },

    saveDefinition,
    planSave,
    saveRefusal,
    firstVersionRow,
    latestOf,

    stateOf: async (app) => {
      const versions = await repository.listSchemaVersions(app.id);
      const latest = versions[0];
      return await stateFrom(
        app,
        latest === undefined ? undefined : { activeRevision: versions.find((v) => v.active)?.revision ?? null, latestRevision: latest.revision },
      );
    },

    statesOf: async (apps) => {
      const heads = await repository.listSchemaHeads();
      return new Map(await Promise.all(apps.map(async (app) => [app.id, await stateFrom(app, heads.get(app.id))] as const)));
    },
  };
}
