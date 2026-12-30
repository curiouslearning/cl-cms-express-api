import type { AccessChange } from '@/shared/http/stored';
import type { AuditRecordType } from './audit-log.record-types';

/**
 * What an audit entry records (Git Issue #63): publish and rollback; promote and demote (#122); `change`, any other
 * write through REST or MCP (#118).
 */
export const AUDIT_KINDS = ['publish', 'rollback', 'promote', 'demote', 'change'] as const;
export type AuditKind = (typeof AUDIT_KINDS)[number];

/** `refused`: stopped by a guard before the action began (a bearer token on a session-only route), nothing was tried. */
export const AUDIT_OUTCOMES = ['succeeded', 'failed', 'refused'] as const;
export type AuditOutcome = (typeof AUDIT_OUTCOMES)[number];

/** How a change was made (#118): a signed-in session, a bearer token on REST, or an MCP tool call. */
export const AUDIT_VIA = ['session', 'bearer', 'mcp'] as const;
export type AuditVia = (typeof AUDIT_VIA)[number];

/** What a `change` entry adds (#118): never a request body, a token or a file. */
export interface AuditChange {
  via: AuditVia;
  /** `<METHOD> <contract path>` (`PATCH /api/words/{id}`), or the MCP tool's name. */
  operation: string;
  /** The request path (REST; for a person's change the contract's path, `/api/users/{email}`); null for MCP. */
  path: string | null;
  /**
   * The ids the change touched: the path's parameters and a created record's id (REST), or what the tool reported (MCP).
   * A person changed through `/api/users` is named by their user id, never their email.
   */
  records: string[];
  /** The HTTP status (REST); null for MCP. */
  status: number | null;
  /** The id of the token that made it (a bearer change on REST, or MCP; never its value); null for a session. */
  tokenId: string | null;
  /** The role and review languages a person had and has (#178), from the stored rows; null when the change altered neither. */
  access: AccessChange | null;
}

/** The manifest and manifest version a language's file came from. */
export interface AuditManifestRef {
  langCode: string;
  manifestId: string;
  version: number;
}

/** Why an action failed: the code and message the caller got, never its details. */
export interface AuditReason {
  code: string;
  message: string;
}

/** Who acted: the signed-in person's user id and their email at the time. */
export interface AuditActor {
  userId: string;
  email: string;
}

/** A person an entry's records name, as the users list holds them when the log is read (Git Issue #200). */
export interface AuditPerson {
  userId: string;
  email: string;
}

/** One audit entry as the read route answers it. */
export interface AuditEntry {
  id: string;
  kind: AuditKind;
  outcome: AuditOutcome;
  /** ISO 8601, UTC. */
  at: string;
  actor: AuditActor;
  revision: number | null;
  rollbackOf: number | null;
  languages: string[];
  manifests: AuditManifestRef[];
  reason: AuditReason | null;
  /** `change` entries only (#118); null for the other kinds. */
  change: AuditChange | null;
  /** The part of the CMS the entry is about (#171), worked out from its kind and operation; null when none fits. */
  recordType: AuditRecordType | null;
  /** The people among a change's records, so the log can show their email; never stored (#200). */
  people: AuditPerson[];
}

/** One page of the audit log, newest first; `total` counts every entry the filter matches. */
export interface AuditEntryList {
  items: AuditEntry[];
  total: number;
  limit: number;
  offset: number;
}
