// Public API types of the apps feature (what the routes send back). Dates are ISO 8601 strings.
import type { Definition, Problem } from './apps.definition';
import type { VersionSuggestion } from './apps.versioning';

export type { Definition, Problem } from './apps.definition';
export type { Change, VersionSuggestion } from './apps.versioning';

/** `current`, or `needs-import` when the stored schema could not become a schema version (contract §8.2). */
export type SchemaStatus = 'current' | 'needs-import';

/** An app in a list. */
export interface AppSummary {
  id: string;
  name: string;
  url: string;
  schemaVersion: string;
  contentCount: number;
  createdAt: string;
  updatedAt: string;
  /** The active schema version's revision; null when the app has no version (legacy). */
  schemaRevision: number | null;
  /** The highest revision; null when the app has no version. */
  latestSchemaRevision: number | null;
  schemaStatus: SchemaStatus;
}

/** A content in a list (no document). */
export interface AppContentSummary {
  id: string;
  appId: string;
  name: string;
  langCode: string;
  /** The app's schemaVersion when the document was last validated. */
  schemaVersion: string;
  createdAt: string;
  updatedAt: string;
  /** Absolute URL of the document on the public, credential-free endpoint (what the launched app fetches). */
  publicUrl: string;
}

/** One content with its document. */
export interface AppContent extends AppContentSummary {
  data: Record<string, unknown>;
  createdBy: string;
  updatedBy: string;
}

/** One app with its schema. */
export interface App extends AppSummary {
  schema: Record<string, unknown>;
  createdBy: string;
  /** Where the app serves its schema: derived from `url` (contract v2 §4). */
  schemaUrl: string;
  /** The last successful fetch of the schema from the app; null when it was uploaded. */
  schemaFetchedAt: string | null;
  /** Why the app needs an import (only when `schemaStatus` is `needs-import`). */
  schemaProblems?: Problem[];
}

export type SchemaVersionSource = 'builder' | 'import-upload' | 'import-app-url' | 'legacy';

/** A schema version in a list (contract §8.1). */
export interface SchemaVersionSummary {
  id: string;
  appId: string;
  revision: number;
  schemaVersion: string;
  source: SchemaVersionSource;
  sourceUrl: string | null;
  createdAt: string;
  createdBy: string;
  /** Contents with a live content version for it. */
  contentCount: number;
  /** Contents without one (what blocks activating it). */
  missingContentCount: number;
  active: boolean;
  latest: boolean;
}

/** One schema version with its definition and compiled schemas. */
export interface SchemaVersion extends SchemaVersionSummary {
  definition: Definition;
  compiled: Record<string, unknown>;
  publicSchema: Record<string, unknown>;
  warnings: Problem[];
  versionSuggestion: VersionSuggestion;
}

/** What `POST …/schema/check` answers (never a 422). */
export interface CheckResult {
  ok: boolean;
  errors: Problem[];
  warnings: Problem[];
  compiled: Record<string, unknown> | null;
  publicSchema: Record<string, unknown> | null;
  versionSuggestion: VersionSuggestion;
}

/** What `POST …/schema/import` answers: the converted definition, checked; nothing is saved. */
export interface ImportResult extends CheckResult {
  definition: Definition;
  source: 'import-upload' | 'import-app-url';
  sourceUrl: string | null;
}
