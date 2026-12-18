/** What an audit entry records (Git Issue #63): publish and rollback now; promote and demote come with #122. */
export const AUDIT_KINDS = ['publish', 'rollback', 'promote', 'demote'] as const;
export type AuditKind = (typeof AUDIT_KINDS)[number];

export const AUDIT_OUTCOMES = ['succeeded', 'failed'] as const;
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
