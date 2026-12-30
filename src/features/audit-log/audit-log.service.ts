import { randomUUID } from 'node:crypto';
import { errorFields, type Logger } from '@/shared/http/logging';
import { NOT_RECORDED_TOOLS, RECORDED_WHEN_STORED_TOOLS } from './audit-log.coverage';
import { recordTypeOf } from './audit-log.record-types';
import type { AuditEntryFilter, AuditEntryRecord, AuditLogRepository } from './audit-log.repository';
import type { AuditActor, AuditChange, AuditEntry, AuditEntryList, AuditKind, AuditManifestRef, AuditOutcome, AuditPerson, AuditReason } from './audit-log.types';

/** How many times `record` tries to store an entry before it writes it to the error log instead. */
export const RECORD_ATTEMPTS = 3;
/** The waits after the first and the second failed try; there is none after the last. */
export const RECORD_BACKOFF_MS = [200, 1000] as const;
/**
 * How long one try may take before it counts as failed (Git Issue #118 review): a hung store holds a write's answer at
 * most 3 × 2 s plus the waits, 7.2 s, before the entry goes to the error log.
 */
export const RECORD_TRY_TIMEOUT_MS = 2000;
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

/** A change through REST or MCP (#118): stored as a `change` entry, outcome `succeeded`. */
export interface AuditChangeInput extends AuditChange {
  /** When the change answered. */
  at: Date;
  actor: AuditActor;
}

/**
 * The port other features call (revisions; promote and demote through `buildCms`, #122). It never throws: an entry the store
 * refuses three times goes to the error log whole, so the action that called it is never undone or half done by it.
 */
export interface AuditRecorder {
  record: (input: AuditEntryInput) => Promise<void>;
}

/** #118: the port the REST mounts and the MCP registry's `onWrite` are given; the same tries and error-log fallback. */
export interface AuditChangeRecorder {
  recordChange: (input: AuditChangeInput) => Promise<void>;
}

export interface AuditLogService extends AuditRecorder, AuditChangeRecorder {
  /** One page of entries, newest first. */
  list: (query: AuditEntryFilter & { limit: number; offset: number }) => Promise<AuditEntryList>;
}

export interface AuditLogServiceDeps {
  repository: AuditLogRepository;
  logger: Pick<Logger, 'error'>;
  /**
   * The people among these record ids, those removed from the allowlist included (#200). The read names them; nothing
   * is stored. Defaults to none.
   */
  findPeople?: (ids: readonly string[]) => Promise<AuditPerson[]>;
  /** Defaults to a random UUID. */
  newId?: () => string;
  /** Waits between tries; defaults to a timer. Tests pass one that returns at once. */
  delay?: (ms: number) => Promise<void>;
  /** Resolves when a try's time is up; defaults to a timer that does not keep the process alive. */
  timeout?: (ms: number) => Promise<void>;
}

const toEntry = (row: AuditEntryRecord, people: ReadonlyMap<string, AuditPerson>): AuditEntry => ({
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
  change:
    row.kind === 'change' && row.via !== null && row.operation !== null
      ? { via: row.via, operation: row.operation, path: row.path, records: row.records, status: row.status, tokenId: row.tokenId, access: row.access }
      : null,
  recordType: recordTypeOf(row),
  people: row.records.flatMap((id) => people.get(id) ?? []),
});

/** The `change` columns of an entry of another kind (#118). */
const NO_CHANGE = { via: null, operation: null, path: null, status: null, records: [], tokenId: null, access: null } as const satisfies Partial<AuditEntryRecord>;

const wait = (ms: number): Promise<void> => new Promise((resolve) => setTimeout(resolve, ms));
const timer = (ms: number): Promise<void> => new Promise((resolve) => setTimeout(resolve, ms).unref());

export function createAuditLogService({
  repository,
  logger,
  findPeople = () => Promise.resolve([]),
  newId = randomUUID,
  delay = wait,
  timeout = timer,
}: AuditLogServiceDeps): AuditLogService {
  /** One `append`, failed once its time is up; the store may still finish it, and `append` keeps one row per id. */
  const appendInTime = (row: AuditEntryRecord): Promise<void> =>
    Promise.race([
      repository.append(row),
      timeout(RECORD_TRY_TIMEOUT_MS).then(() => {
        throw new Error(`the audit store did not answer within ${String(RECORD_TRY_TIMEOUT_MS)} ms`);
      }),
    ]);

  /** Tries `append` up to three times, each in time; after the third failure the whole entry goes to the error log. Never throws. */
  const store = async (row: AuditEntryRecord): Promise<void> => {
    let failure: unknown;
    for (let attempt = 0; attempt < RECORD_ATTEMPTS; attempt += 1) {
      try {
        await appendInTime(row);
        return;
      } catch (error: unknown) {
        failure = error;
      }
      const backoff = RECORD_BACKOFF_MS[attempt];
      if (backoff !== undefined) await delay(backoff);
    }
    logger.error(NOT_RECORDED_MESSAGE, { entry: { ...row, at: row.at.toISOString() }, ...errorFields(failure, false) });
  };

  return {
    record: ({ actor, ...input }) => store({ id: newId(), ...input, actorUserId: actor.userId, actorEmail: actor.email, ...NO_CHANGE }),

    recordChange: ({ at, actor, via, operation, path, records, status, tokenId, access }) =>
      store({
        id: newId(),
        kind: 'change',
        outcome: 'succeeded',
        at,
        actorUserId: actor.userId,
        actorEmail: actor.email,
        revision: null,
        rollbackOf: null,
        languages: [],
        manifests: [],
        reason: null,
        via,
        operation,
        path,
        status,
        records,
        tokenId,
        access,
      }),

    list: async ({ limit, offset, ...filter }) => {
      const page = await repository.findPage({ limit, offset, ...filter });
      // One lookup for the page.
      const ids = [...new Set(page.rows.flatMap((row) => row.records))];
      const people = new Map((ids.length === 0 ? [] : await findPeople(ids)).map((person) => [person.userId, person]));
      return { items: page.rows.map((row) => toEntry(row, people)), total: page.total, limit, offset };
    },
  };
}

/** An MCP write tool call that succeeded, as the MCP registry's `onWrite` port gives it (#118). */
export interface AuditToolWrite {
  tool: string;
  user: { id: string; email: string };
  /** The calling token's id (never its value). */
  tokenId: string;
  ids: readonly string[];
  /** The tool said it stored nothing this time; honoured for `RECORDED_WHEN_STORED_TOOLS` only. */
  nothingStored?: boolean;
}

/**
 * Git Issue #118: the MCP registry's `onWrite`. A successful write tool call is a `change` entry via `mcp`, its
 * operation the tool's name and its records the ids the tool reported; a check-only tool (`NOT_RECORDED_TOOLS`) and a
 * call that touched nothing (a dry run, an apply that changed nothing) are not recorded.
 */
export const toolChangeRecorder =
  (changes: AuditChangeRecorder, now: () => Date = () => new Date()) =>
  async ({ tool, user, tokenId, ids, nothingStored = false }: AuditToolWrite): Promise<void> => {
    if (tool in NOT_RECORDED_TOOLS || ids.length === 0) return;
    if (tool in RECORDED_WHEN_STORED_TOOLS && nothingStored) return;
    await changes.recordChange({ at: now(), actor: { userId: user.id, email: user.email }, via: 'mcp', operation: tool, path: null, records: [...ids], status: null, tokenId, access: null });
  };
