// What this release does with the previous release's writes (spec 017, contract §8.2, §8.3.4, research R16, R21):
// adopting contents it wrote as content versions, and the start-up sync (orphan sweep, legacy import and activation,
// import of a schema it wrote, adoption).
import { randomUUID } from 'node:crypto';
import { AppError } from '@/shared/http/errors';
import { errorFields, type Logger } from '@/shared/http/logging';
import { importJsonSchema } from './apps.import';
import { mirrorSchemaOf } from './apps.mirror';
import { canonicalJson } from './apps.versioning';
import { resolveForAdoption, type ProjectReferences } from './apps.references';
import type { AppContentRecord, AppRecord, AppsRepository } from './apps.repository';
import { SYSTEM_USER } from './apps.fixtures';
import { createSchemaVersionsService, isSchemaless, schemaDiffers, type SchemaVersionsService } from './apps.schema-versions.service';

/** The previous release wrote the content after this release last did (contract §8.3.4). */
export const isPreviousReleaseEdit = (row: Pick<AppContentRecord, 'syncedAt' | 'updatedAt'>): boolean =>
  row.syncedAt !== null && row.syncedAt.getTime() !== row.updatedAt.getTime();

export interface AdoptionDeps {
  repository: AppsRepository;
  projectReferences: ProjectReferences;
  now?: () => Date;
  generateId?: () => string;
  /** Where a skipped content is reported (ids and counts only, never its data). */
  logger?: Pick<Logger, 'warn'>;
}

/**
 * Adopts a content's stored document (contract §8.3.4): a content version (`source: adopted`, by the stored
 * `updatedBy`) pinned to the app's version whose `schemaVersion` equals the stored one, not re-validated, its
 * references resolved with `base` (unresolved when it is undefined). The mirror stays the served version's. Returns
 * the content as stored after it, or undefined when the stored string names no version of the app.
 */
export async function adoptContent(
  { repository, projectReferences, now = () => new Date(), generateId = randomUUID, logger }: AdoptionDeps,
  app: AppRecord,
  row: AppContentRecord,
  base: string | undefined,
): Promise<AppContentRecord | undefined> {
  const named = (await repository.listSchemaVersions(app.id)).find((v) => v.schemaVersion === row.schemaVersion);
  const target = named && (await repository.findSchemaVersionById(named.id));
  if (!target) return undefined;
  const resolution = await resolveForAdoption(target.definition, row.data, row.langCode, base, projectReferences);
  const written = await repository.insertContentVersion(
    row.id,
    {
      id: generateId(),
      contentId: row.id,
      appId: row.appId,
      schemaId: target.id,
      schemaVersion: target.schemaVersion,
      data: row.data,
      resolved: resolution.resolved,
      hasReferences: resolution.hasReferences,
      source: 'adopted',
      basedOnVersionId: null,
      createdAt: now(),
      createdBy: row.updatedBy,
    },
    resolution.references,
    { updatedAt: row.updatedAt, updatedBy: row.updatedBy },
  );
  if (typeof written === 'object' && 'referencesGone' in written) {
    // The content stays unsynced and is tried again at the next start; say so, without its text.
    logger?.warn('start-up sync: a content was skipped, its referenced assets are gone', {
      appId: row.appId,
      contentId: row.id,
      gone: written.referencesGone.length,
    });
    return undefined;
  }
  if (typeof written !== 'object') return undefined;
  // Adopted for a version that is not served while another one is: the mirror goes back to the served version.
  if (app.activeSchemaId !== null && target.id !== app.activeSchemaId) {
    const served = await repository.liveContentVersion(row.id, app.activeSchemaId);
    if (served) {
      const restored = await repository.updateContent(row.id, { data: served.data, schemaVersion: served.schemaVersion });
      if (typeof restored === 'object') return restored;
    }
  }
  return written;
}

export interface StartUpSyncDeps extends AdoptionDeps {
  /** PUBLIC_API_BASE: the origin of the URLs in adopted snapshots; unset → adopted references stay unresolved. */
  publicApiBase?: string | undefined;
  logger?: Pick<Logger, 'info' | 'warn'>;
}

/** What one start-up sync did. */
export interface StartUpSyncReport {
  imported: number;
  activated: number;
  adopted: number;
  failedApps: string[];
}

/**
 * The start-up sync (research R16, R21): sweeps orphans; imports and activates the schema of each app without a
 * version (`legacy`, by `system`); imports a schema the previous release wrote into `apps.schema` as a new, inactive
 * version and restores `apps.schema` to the active one's; adopts every unsynced content whose stored schema version
 * names a version of its app. Idempotent. One app's failure is logged and leaves it as it is (`needs-import` on
 * read); start-up never fails because of it.
 */
export async function startUpSync(deps: StartUpSyncDeps): Promise<StartUpSyncReport> {
  const { repository, logger, publicApiBase, now = () => new Date(), generateId = randomUUID } = deps;
  const versions: SchemaVersionsService = createSchemaVersionsService({
    repository,
    // The sync never fetches: it imports what is stored.
    fetchSchema: () => Promise.reject(new Error('The start-up sync does not fetch schemas')),
    now,
    generateId,
  });
  const report: StartUpSyncReport = { imported: 0, activated: 0, adopted: 0, failedApps: [] };
  try {
    await repository.sweepOrphans();
  } catch (error: unknown) {
    // Logged as errorFields gives it, so a failed query's parameters (documents, emails) never reach the log (Git Issue #149).
    logger?.warn('start-up sync: the orphan sweep failed', errorFields(error, false));
  }
  for (const listed of await repository.listApps()) {
    try {
      const app = await syncSchema(versions, repository, listed, report);
      if (!app || app.activeSchemaId === null) continue;
      for (const row of await repository.unsyncedContents(app.id)) {
        if (await adoptContent(deps, app, row, publicApiBase)) report.adopted += 1;
      }
    } catch (error: unknown) {
      report.failedApps.push(listed.name);
      logger?.warn('start-up sync: an app could not be synced', { appId: listed.id, ...errorFields(error, false) });
    }
  }
  if (report.imported + report.adopted + report.failedApps.length > 0) logger?.info('start-up sync', { ...report });
  return report;
}

/** The schema part of the sync for one app; returns the app as it is afterwards (undefined when it is gone). */
async function syncSchema(
  versions: SchemaVersionsService,
  repository: AppsRepository,
  app: AppRecord,
  report: StartUpSyncReport,
): Promise<AppRecord | undefined> {
  if (isSchemaless(app)) return app;
  const imported = importJsonSchema(app.schema);
  if (app.activeSchemaId === null) {
    if (!imported.ok) return app;
    // The app's first version: saved and activated by `system` (D14); its fetch time is kept.
    if (!(await saved(versions, app, imported.definition, null, { schemaFetchedAt: app.schemaFetchedAt }))) return app;
    report.imported += 1;
    report.activated += 1;
    return repository.findApp(app.id);
  }
  const active = await repository.findSchemaVersionById(app.activeSchemaId);
  if (!active) return app;
  const mirror = mirrorSchemaOf(active.compiled);
  if (!schemaDiffers(app, active.compiled)) {
    // Written by an earlier build with the full compiled schema: the mirror the previous release can compile (T022).
    if (canonicalJson(app.schema) === canonicalJson(mirror)) return app;
    const rewritten = await repository.updateApp(app.id, { schema: mirror });
    return typeof rewritten === 'object' ? rewritten : undefined;
  }
  if (!imported.ok) return app;
  // Written by the previous release: a new, inactive version (A17), then apps.schema back to the active one's.
  const latest = await versions.latestOf(app.id);
  if (!(await saved(versions, app, imported.definition, latest?.revision ?? null, {}))) return app;
  report.imported += 1;
  const restored = await repository.updateApp(app.id, { schema: mirror, schemaVersion: active.schemaVersion });
  return typeof restored === 'object' ? restored : undefined;
}

/** Saves a legacy version; a refusal by the save rules (an error, a taken or not greater string) leaves the app. */
async function saved(
  versions: SchemaVersionsService,
  app: AppRecord,
  definition: Parameters<SchemaVersionsService['saveDefinition']>[1],
  base: number | null,
  options: { schemaFetchedAt?: Date | null },
): Promise<boolean> {
  try {
    await versions.saveDefinition(app, definition, base, { source: 'legacy', sourceUrl: null }, SYSTEM_USER, options);
    return true;
  } catch (error: unknown) {
    if (error instanceof AppError) return false;
    throw error;
  }
}
