/** What an audit entry records (Git Issue #63): publish and rollback now; promote and demote come with #122. */
export const AUDIT_KINDS = ['publish', 'rollback', 'promote', 'demote'] as const;
export type AuditKind = (typeof AUDIT_KINDS)[number];

/** `refused`: stopped by a guard before the action began (a bearer token on a session-only route), nothing was tried. */
export const AUDIT_OUTCOMES = ['succeeded', 'failed', 'refused'] as const;
export type AuditOutcome = (typeof AUDIT_OUTCOMES)[number];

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
}

/** One page of the audit log, newest first; `total` counts every entry the filter matches. */
export interface AuditEntryList {
  items: AuditEntry[];
  total: number;
  limit: number;
  offset: number;
}
