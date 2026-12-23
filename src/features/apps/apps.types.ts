// Public API types of the apps feature (what the routes send back). Dates are ISO 8601 strings.
import type { DraftStatus } from './apps.schema';
import type { Definition, Problem, ReferenceKind } from './apps.definition';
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
  /** The engine whose gameplay data schema this app holds (spec 040); null when it is not linked. */
  engineSlug: string | null;
}

/** What the public content endpoint answers for a content (contract §6.6, §8.3). */
export type PublicStatus = 'served' | 'legacy' | 'not-resolved' | 'missing-version';

/** A content's live version for one schema revision (contract §8.3). */
export interface LiveContentVersion {
  id: string;
  schemaRevision: number;
  schemaVersion: string;
  createdAt: string;
  createdBy: string;
  /** Its schema version is the active one (it is the served version). */
  active: boolean;
  /** Its schema version is not the active one. */
  schemaOutdated: boolean;
  referencesOutdated: boolean;
}

/** A reference whose snapshot no longer matches its target (contract §9). */
export interface OutdatedReference {
  path: string;
  type: ReferenceKind;
  id: string;
  reason: 'changed' | 'missing' | 'wrong-language' | 'snapshot-stale';
}

/** A content in a list (no document). */
export interface AppContentSummary {
  id: string;
  appId: string;
  name: string;
  langCode: string;
  /** The served version's schema version, else the stored document's (legacy). */
  schemaVersion: string;
  createdAt: string;
  updatedAt: string;
  /** Absolute URL of the document on the public, credential-free endpoint (what the launched app fetches). */
  publicUrl: string;
  /** The served version's revision; null when the content is not served from a version. */
  schemaRevision: number | null;
  /** One per revision the content has a live version for, by revision ascending; [] when unversioned. */
  versions: LiveContentVersion[];
  /** No live version for the active schema version (unversioned included). */
  schemaOutdated: boolean;
  /** The served version's flag (false when there is none). */
  referencesOutdated: boolean;
  /** The previous release wrote the content after this release last did (contract §8.3.4). */
  previousReleaseEdit: boolean;
  publicStatus: PublicStatus;
  /**
   * The pending drafts (Git Issue #120), one per revision at most, by revision ascending: versions written with a
   * token that a signed-in editor has not accepted or discarded yet. Never served.
   */
  drafts: DraftContentVersion[];
  /**
   * A proposed document (Git Issue #120): a token created it and no editor accepted a draft of it yet, so it has no
   * content row, only drafts. Listed only on request (`proposed=true`), read with `draft=true`; nothing is served.
   */
  proposed: boolean;
}

/** A pending draft of a content (Git Issue #120). */
export interface DraftContentVersion {
  id: string;
  schemaRevision: number;
  schemaVersion: string;
  createdAt: string;
  /** Who wrote it: the token's owner, or the person who generated it (Git Issue #55). */
  createdBy: string;
  /** How it was written (Git Issue #55): `generated` from another language's version, else by an AI client's token. */
  source: ContentVersionSummary['source'];
}

/** A content version in a list (contract §8.3). */
export interface ContentVersionSummary {
  id: string;
  contentId: string;
  schemaRevision: number;
  schemaVersion: string;
  /**
   * `accepted`: stored from a draft a signed-in editor accepted (`basedOnVersionId` is the draft). `generated`: a draft
   * filled from another language's document and the library (Git Issue #55).
   */
  source: 'editor' | 're-resolve' | 'adopted' | 'accepted' | 'generated';
  basedOnVersionId: string | null;
  createdAt: string;
  createdBy: string;
  /** The newest non-draft version of its content for its schema version. */
  live: boolean;
  /** Live and its schema version is active. */
  served: boolean;
  /** Its schema version is not the active one. */
  schemaOutdated: boolean;
  hasReferences: boolean;
  /** Its createdAt when it has a snapshot; null otherwise. */
  resolvedAt: string | null;
  /** Null for a version a person wrote; a draft's status otherwise (Git Issue #120). A draft is never live. */
  draftStatus: DraftStatus | null;
  /** Who accepted or discarded the draft, and when; null otherwise. */
  reviewedBy: string | null;
  reviewedAt: string | null;
}

/** One content version with its authoring document. */
export interface ContentVersion extends ContentVersionSummary {
  data: Record<string, unknown>;
  /** Computed for live versions; false for superseded ones. */
  referencesOutdated: boolean;
  /** [] for superseded ones. */
  outdatedReferences: OutdatedReference[];
}

/** One content with the document of the version it shows (contract §8.3 GET detail). */
export interface AppContent extends AppContentSummary {
  data: Record<string, unknown>;
  /** The shown version; null for an unversioned content. */
  version: ContentVersionSummary | null;
  /** The shown version's createdAt when it has a snapshot. */
  resolvedAt: string | null;
  /** The shown version's. */
  outdatedReferences: OutdatedReference[];
  createdBy: string;
  updatedBy: string;
}

/** A reference a language version could not fill (Git Issue #55). */
export interface MissingReference {
  /** JSON Pointer of the reference in the document. */
  path: string;
  type: ReferenceKind;
  /** The source language's item. */
  sourceId: string;
  /** Its text (a sound: its letter and phoneme); null when the source library no longer has it. */
  label: string | null;
}

/** A reference a language version filled (Git Issue #55), with both texts so a reviewer can check the pairing. */
export interface MatchedReference {
  path: string;
  type: ReferenceKind;
  sourceId: string;
  targetId: string;
  /** The source item's text (a sound: its letter and phoneme); null when the library no longer has it. */
  label: string | null;
  /** The target item's text; null when the target library does not have it (a wrong choice, refused when checked). */
  targetLabel: string | null;
  /** Filled by the caller's choice rather than matched by key. */
  chosen: boolean;
}

/**
 * A reference only a choice can fill (Git Issue #55): its key has a collision suffix (`-2`, `-3`, …) on either side,
 * or several target items share its slug, so a match by key could be the wrong item.
 */
export interface ChoiceNeeded {
  path: string;
  type: ReferenceKind;
  sourceId: string;
  label: string;
  /** The target items it could be, with their texts, by key. */
  candidates: { id: string; label: string }[];
}

/** The answer of a language version (Git Issue #55): what was filled and what is missing, and the stored draft. */
export interface LanguageVersionResult {
  sourceContentId: string;
  /** The source's live version that was copied. */
  sourceVersionId: string;
  langCode: string;
  /** The target document's name. */
  name: string;
  schemaRevision: number;
  schemaVersion: string;
  /** References in the document, and how many were filled (matched or chosen). */
  references: number;
  filled: number;
  /** The filled references, in document order. */
  matched: MatchedReference[];
  /** In document order. */
  missing: MissingReference[];
  /** Missing references per kind, every kind present. */
  missingByType: Record<ReferenceKind, number>;
  /** The references that need a choice, in document order. */
  needsChoice: ChoiceNeeded[];
  /** Nothing is missing and nothing needs a choice. */
  ready: boolean;
  dryRun: boolean;
  /** The target document's draft waiting for review for the revision, which creating supersedes; null when none. */
  pendingDraft: { id: string; createdBy: string; createdAt: string; source: ContentVersionSummary['source'] } | null;
  /** The draft this one superseded (the pending draft above); null when nothing was stored or none was waiting. */
  supersededDraftId: string | null;
  /** The target document with its new pending draft shown; null when nothing was stored. */
  content: AppContent | null;
}

/** A copy of a content version's document checked against a target schema revision; nothing is stored. */
export interface PreparedContentVersion {
  schemaRevision: number;
  schemaVersion: string;
  /** The source version; null when copied from a stored document. */
  basedOnVersionId: string | null;
  data: Record<string, unknown>;
  ok: boolean;
  issues: { path: string; message: string; code?: string }[];
}

/** One app with its schema. */
export interface App extends AppSummary {
  schema: Record<string, unknown>;
  createdBy: string;
  /** Where the app serves its schema: derived from `url` (contract v2 §4). */
  schemaUrl: string;
  /**
   * When the schema in force was fetched from the app (the save time of a version imported from the app's URL); null
   * when it was uploaded or built in the CMS (Git Issue #73).
   */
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

/** One live content version that references a grapheme, sound or word (contract §8.5). */
export interface Usage {
  appId: string;
  appName: string;
  contentId: string;
  contentName: string;
  langCode: string;
  contentVersionId: string;
  schemaRevision: number;
  schemaVersion: string;
  /** That schema version is the app's active one. */
  active: boolean;
  /** By path. */
  references: { path: string; type: ReferenceKind; id: string }[];
}

/** A content that blocks activating a schema version (contract §8.1a). */
export interface BlockingContent {
  contentId: string;
  name: string;
  langCode: string;
  reason: 'missing-version' | 'previous-release-edit';
}

/** Whether a schema version can be activated (contract §8.1a). */
export interface ActivationReadiness {
  revision: number;
  active: boolean;
  /** `blocking` is empty. */
  ready: boolean;
  /** By name, language, id. */
  blocking: BlockingContent[];
}

/** One activation of a schema version (contract §8.1a). */
export interface SchemaActivation {
  id: string;
  appId: string;
  revision: number;
  schemaVersion: string;
  /** null for the app's first activation. */
  previousRevision: number | null;
  activatedAt: string;
  /** Email; `system` for the start-up import. */
  activatedBy: string;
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

/**
 * An app's schema proposal (Git Issue #119): the schema its engine's newest upload carried, as an import result checked
 * against the app's latest version when it is read, with where it came from. An admin saves its definition as a version.
 */
export interface SchemaProposal extends ImportResult {
  appId: string;
  /** The engine upload (content item) that carried it. */
  contentItemId: string;
  engineSlug: string;
  /** The uploader's email. */
  uploadedBy: string;
  createdAt: string;
}

/** The app linked to an engine, as an engine's gameplay data schema names it (spec 040). */
export interface EngineSchemaApp {
  id: string;
  name: string;
  schemaStatus: SchemaStatus;
  schemaRevision: number | null;
  latestSchemaRevision: number | null;
}

/** The app linked to an engine and its active schema version (spec 040); nulls when unlinked or without a version. */
export interface EngineAppSchema {
  app: EngineSchemaApp | null;
  schema: SchemaVersion | null;
}
