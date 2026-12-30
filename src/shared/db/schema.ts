// Every table of the API, for the database client and drizzle-kit (drizzle.config.ts). Tables are declared in each
// feature's `<feature>.schema.ts` and re-exported here through the feature's public `index.ts` only (constitution I).
export { coresTable, coreSlugsTable, enginesTable, engineSlugsTable } from '@/features/engines';
export { languagesTable } from '@/features/languages';
export { languageAppOverridesTable } from '@/features/language-apps';
export { usersTable } from '@/features/users';
export { mcpTokensTable } from '@/features/mcp-tokens';
export { mcpOAuthClientsTable, mcpOAuthCodesTable, mcpOAuthGrantsTable } from '@/features/mcp-oauth';
export { manifestsTable } from '@/features/manifests';
export { contentItemsTable, contentItemVersionsTable, pendingPackDeletionsTable, uploadClaimsTable } from '@/features/content-items';
export { publishingStateTable } from '@/features/publishing';
export { sessionsTable } from '@/features/session';
export { previewsTable } from '@/features/previews';
export { graphemesTable, phonemesTable, graphemeSoundsTable, wordsTable, wordSegmentsTable } from '@/features/phonics';
export {
  libraryAssetsTable,
  libraryAudioVersionsTable,
  libraryGraphemeAudioTable,
  libraryMediaDraftsTable,
  libraryReviewsTable,
  librarySnapshotItemsTable,
  librarySnapshotsTable,
  sentencesTable,
  uiTextsTable,
  syllablesTable,
} from '@/features/library';
export {
  appsTable,
  appContentsTable,
  appSchemaVersionsTable,
  appSchemaActivationsTable,
  appContentVersionsTable,
  appContentReferencesTable,
  appContentDraftsTable,
  appSchemaProposalsTable,
} from '@/features/apps';
// POC (CLT-129): saved game asset requirement lists.
export { engineRequirementVersionsTable, requirementActivationsTable } from '@/features/requirements';
// v2 publish attempts (spec 032, CLT-209).
export { revisionsTable } from '@/features/revisions';
// Manifests with pinned versions (#121).
export { gameManifestEntriesTable, gameManifestStepsTable, gameManifestsTable } from '@/features/game-manifests';
// Groups and the manifest each gets per language (Git Issue #65).
export { groupManifestsTable, groupsTable } from '@/features/groups';
// The audit log (Git Issue #63).
export { auditEntriesTable } from '@/features/audit-log';
// Who reviews which assets by when (Git Issue #62).
export { reviewAssignmentChecksTable, reviewAssignmentsTable } from '@/features/review-assignments';
