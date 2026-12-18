import { randomUUID } from 'node:crypto';
import { errorFields, type Logger } from '@/shared/http/logging';
import type { AuditEntryFilter, AuditEntryRecord, AuditLogRepository } from './audit-log.repository';
import type { AuditActor, AuditEntry, AuditEntryList, AuditKind, AuditManifestRef, AuditOutcome, AuditReason } from './audit-log.types';

/** How many times `record` tries to store an entry before it writes it to the error log instead. */
export const RECORD_ATTEMPTS = 3;
/** The error log's message for an entry the store refused three times (search the server log for it). */
export const NOT_RECORDED_MESSAGE = 'audit entry not recorded';

/** What the acting feature knows about an action; the service adds the id. */
export interface AuditEntryInput {
  kind: AuditKind;
  outcome: AuditOutcome;
  /** The acting feature's clock when the outcome was known. */
  at: Date;
  actor: AuditActor;
  revision: number | null;
  rollbackOf: number | null;
  languages: string[];
  manifests: AuditManifestRef[];
  reason: AuditReason | null;
}

/**
 * The port other features call (revisions now; promote and demote with #122). It never throws: an entry the store
 * refuses three times goes to the error log whole, so the action that called it is never undone or half done by it.
 */
export interface AuditRecorder {
  record: (input: AuditEntryInput) => Promise<void>;
}

export interface AuditLogService extends AuditRecorder {
  /** One page of entries, newest first. */
  list: (query: AuditEntryFilter & { limit: number; offset: number }) => Promise<AuditEntryList>;
}

export interface AuditLogServiceDeps {
  repository: AuditLogRepository;
  logger: Pick<Logger, 'error'>;
  /** Defaults to a random UUID. */
  newId?: () => string;
}

const toEntry = (row: AuditEntryRecord): AuditEntry => ({
  id: row.id,
  kind: row.kind,
  outcome: row.outcome,
  at: row.at.toISOString(),
  actor: { userId: row.actorUserId, email: row.actorEmail },
  revision: row.revision,
  rollbackOf: row.rollbackOf,
  languages: row.languages,
  manifests: row.manifests,
  reason: row.reason,
});

export function createAuditLogService({ repository, logger, newId = randomUUID }: AuditLogServiceDeps): AuditLogService {
  return {
    record: async ({ actor, ...input }) => {
      const row: AuditEntryRecord = { id: newId(), ...input, actorUserId: actor.userId, actorEmail: actor.email };
      let failure: unknown;
      for (let attempt = 0; attempt < RECORD_ATTEMPTS; attempt += 1) {
        try {
          await repository.append(row);
          return;
        } catch (error: unknown) {
          failure = error;
        }
      }
      logger.error(NOT_RECORDED_MESSAGE, { entry: { ...row, at: row.at.toISOString() }, ...errorFields(failure, false) });
    },

    list: async ({ limit, offset, ...filter }) => {
      const page = await repository.findPage({ limit, offset, ...filter });
      return { items: page.rows.map(toEntry), total: page.total, limit, offset };
    },
  };
}
