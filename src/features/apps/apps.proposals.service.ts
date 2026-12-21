// Schema proposals (Git Issue #119): an engine upload's content-schema.json, converted as an imported schema is and kept
// for the app linked to the engine, waiting for an admin to save it as a version. No upload writes a schema version.
import { CodedConflictError, NotFoundError } from '@/shared/http/errors';
import { errorFields, type Logger } from '@/shared/http/logging';
import { importJsonSchema } from './apps.import';
import { readSchemaFile as readFromZip, SCHEMA_FILE } from './apps.package';
import type { SchemaProposalsRepository } from './apps.proposals.repository';
import type { AppsRepository } from './apps.repository';
import type { SchemaVersionsService } from './apps.schema-versions.service';
import type { SchemaProposal } from './apps.types';
import { canonicalJson } from './apps.versioning';

/** An engine ZIP being uploaded, still in its temporary file, and the id its version will have. */
export interface SchemaPackage {
  engineSlug: string;
  itemId: string;
  zipPath: string;
  /** The uploader's email. */
  uploadedBy: string;
}

/** What became of an engine ZIP's schema file (the upload's `schema` notice). */
export type SchemaPackageOutcome =
  | { outcome: 'none' }
  | { outcome: 'proposed'; appId: string }
  | { outcome: 'unchanged'; appId: string; revision: number }
  | { outcome: 'unlinked' }
  | { outcome: 'invalid' | 'error'; message: string };

export interface SchemaProposalsServiceDeps {
  proposals: SchemaProposalsRepository;
  apps: Pick<AppsRepository, 'findApp' | 'findAppByEngine'>;
  versions: Pick<SchemaVersionsService, 'check' | 'latestOf'>;
  /** The strict reader of the ZIP's schema file (`apps.package.ts`); replaced in tests. */
  readSchemaFile?: (zipPath: string) => Promise<Record<string, unknown> | undefined>;
  now?: () => Date;
  /** Where a failure to keep a proposal is logged, as `errorFields` gives it (never answered to the uploader). */
  logger?: Pick<Logger, 'warn'>;
}

/** The `error` outcome's message: the failure itself is logged, not answered (review of Git Issue #119). */
export const PROPOSAL_NOT_STORED = 'the proposal could not be stored';

export interface SchemaProposalsService {
  /**
   * Reads and converts the ZIP's schema file now, while the upload is still in its temporary file, and returns the step
   * that stores it once the upload is recorded. Neither step throws: every outcome is a notice.
   */
  openPackage: (pkg: SchemaPackage) => Promise<() => Promise<SchemaPackageOutcome>>;
  /**
   * The app's proposal, checked against its latest version now; 404 for an unknown app or no proposal, or one from an
   * engine the app is no longer linked to.
   */
  get: (appId: string) => Promise<SchemaProposal>;
  /**
   * Removes the app's proposal of the upload `contentItemId` (the one the admin opened); 404 when it has none, 409
   * `SCHEMA_PROPOSAL_REPLACED` (`details.contentItemId`, the stored one's) when a newer upload replaced it, removing
   * nothing.
   */
  dismiss: (appId: string, contentItemId: string) => Promise<void>;
}

const messageOf = (error: unknown): string => (error instanceof Error ? error.message : String(error));

export function createSchemaProposalsService({
  proposals,
  apps,
  versions,
  readSchemaFile = readFromZip,
  now = () => new Date(),
  logger,
}: SchemaProposalsServiceDeps): SchemaProposalsService {
  const done = (outcome: SchemaPackageOutcome) => () => Promise.resolve(outcome);
  const noProposal = (appId: string) => new NotFoundError(`App ${appId} has no schema proposal`);

  return {
    openPackage: async ({ engineSlug, itemId, zipPath, uploadedBy }) => {
      let schema: Record<string, unknown> | undefined;
      try {
        schema = await readSchemaFile(zipPath);
      } catch (error: unknown) {
        return done({ outcome: 'invalid', message: messageOf(error) });
      }
      if (schema === undefined) return done({ outcome: 'none' });
      const imported = importJsonSchema(schema);
      if (!imported.ok) return done({ outcome: 'invalid', message: `${SCHEMA_FILE} cannot be imported: ${imported.reason}` });
      const { definition, warnings } = imported;

      // Once the upload is recorded: the app linked now gets it (a link may have changed meanwhile).
      return async (): Promise<SchemaPackageOutcome> => {
        try {
          const app = await apps.findAppByEngine(engineSlug);
          if (!app) return { outcome: 'unlinked' };
          const check = await versions.check(app.id, definition);
          const [error] = check.errors;
          if (error !== undefined) return { outcome: 'invalid', message: `${SCHEMA_FILE}: ${error.message}` };
          const latest = await versions.latestOf(app.id);
          if (latest && canonicalJson(latest.definition) === canonicalJson(definition)) {
            return { outcome: 'unchanged', appId: app.id, revision: latest.revision };
          }
          await proposals.put({ appId: app.id, contentItemId: itemId, engineSlug, definition, warnings, uploadedBy, createdAt: now() });
          return { outcome: 'proposed', appId: app.id };
        } catch (error: unknown) {
          // Logged as errorFields gives it, so a failed query's parameters never reach the log (Git Issue #149).
          logger?.warn('content-schema.json could not be kept as a proposal', { engineSlug, contentItemId: itemId, ...errorFields(error, false) });
          return { outcome: 'error', message: PROPOSAL_NOT_STORED };
        }
      };
    },

    get: async (appId) => {
      const app = await apps.findApp(appId);
      if (!app) throw new NotFoundError(`App ${appId} not found`);
      const row = await proposals.find(appId);
      // A proposal from an engine the app is no longer linked to (re-linked or unlinked) is stale: ignored.
      if (!row || row.engineSlug !== app.engineSlug) throw noProposal(appId);
      const check = await versions.check(appId, row.definition);
      return {
        ...check,
        warnings: [...row.warnings, ...check.warnings],
        definition: row.definition,
        source: 'import-upload',
        sourceUrl: null,
        appId: row.appId,
        contentItemId: row.contentItemId,
        engineSlug: row.engineSlug,
        uploadedBy: row.uploadedBy,
        createdAt: row.createdAt.toISOString(),
      };
    },

    dismiss: async (appId, contentItemId) => {
      if (await proposals.remove(appId, contentItemId)) return;
      const stored = await proposals.find(appId);
      if (!stored) throw noProposal(appId);
      throw new CodedConflictError(
        'SCHEMA_PROPOSAL_REPLACED',
        `The schema proposal of app ${appId} is now upload ${stored.contentItemId}'s, not upload ${contentItemId}'s: read it again`,
        { contentItemId: stored.contentItemId },
      );
    },
  };
}
