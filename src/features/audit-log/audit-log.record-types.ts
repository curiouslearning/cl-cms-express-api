import type { AuditKind } from './audit-log.types';

/** What belongs to a kind of record: the entries' kinds, the REST mounts (`/api/<mount>`) and the MCP tools' name prefixes. */
interface RecordTypeRule {
  kinds: readonly AuditKind[];
  mounts: readonly string[];
  tools: readonly string[];
}

/**
 * The kinds of record an entry can be about (Git Issue #171), one per part of the CMS. Nothing is stored: an entry's
 * kind and operation say it, so entries recorded before this list are found too. Letters, sounds, words, syllables,
 * sentences and UI text are one kind, as one MCP tool writes them all and its entry does not say which.
 * audit-log.coverage.feature fails when a recorded write has none.
 */
export const RECORD_TYPES = {
  language: { kinds: [], mounts: ['languages'], tools: ['languages_', 'language_apps_'] },
  library: { kinds: [], mounts: ['phonemes', 'graphemes', 'syllables', 'words', 'sentences', 'library', 'ui-texts'], tools: ['library_'] },
  app: { kinds: [], mounts: ['apps'], tools: ['apps_', 'app_contents_'] },
  engine: { kinds: [], mounts: ['engines', 'engine-slugs', 'core-slugs'], tools: ['engines_', 'engine_slugs_', 'core_slugs_'] },
  'content-item': { kinds: [], mounts: ['content-items'], tools: ['content_items_'] },
  manifest: { kinds: ['promote', 'demote'], mounts: ['game-manifests', 'manifests'], tools: [] }, // `manifests`: entries of before #45
  group: { kinds: [], mounts: ['groups'], tools: [] },
  'review-assignment': { kinds: [], mounts: ['review-assignments'], tools: ['review_assignments_'] },
  requirements: { kinds: [], mounts: ['requirements'], tools: ['requirements_'] },
  publish: { kinds: ['publish', 'rollback'], mounts: ['publishing'], tools: [] }, // `publishing`: entries of before #45
  user: { kinds: [], mounts: ['users'], tools: [] },
  token: { kinds: [], mounts: ['mcp-tokens'], tools: [] },
} as const satisfies Record<string, RecordTypeRule>;

export type AuditRecordType = keyof typeof RECORD_TYPES;
export const AUDIT_RECORD_TYPES = Object.keys(RECORD_TYPES) as [AuditRecordType, ...AuditRecordType[]];

/** A kind of record's rule, typed alike for every kind. */
export const ruleOf = (recordType: AuditRecordType): RecordTypeRule => RECORD_TYPES[recordType];

/**
 * An entry's kind of record; null when its operation fits none (a route or tool since removed). A REST operation is
 * `PATCH /api/words/{id}`, its mount the third part between slashes; an MCP tool's name has no slash.
 */
export const recordTypeOf = ({ kind, operation }: { kind: AuditKind; operation: string | null }): AuditRecordType | null => {
  const mount = operation?.split('/')[2];
  const belongs = ({ kinds, mounts, tools }: RecordTypeRule): boolean =>
    kinds.includes(kind) || (mount !== undefined && mounts.includes(mount)) || tools.some((prefix) => operation?.startsWith(prefix) === true);
  return AUDIT_RECORD_TYPES.find((recordType) => belongs(ruleOf(recordType))) ?? null;
};
