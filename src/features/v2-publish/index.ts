// v2 publishing (spec 031, CLT-207): the pure function that turns a snapshot of CMS data into the v2 files to publish.
// T7 (CLT-209, spec 032) loads the snapshot, writes the bucket and records revisions in src/features/revisions.
export { V2GenerateError } from './v2-publish.errors';
export { generateV2Files, isPublishableLanguage } from './v2-publish.generate';
export type { V2Files, V2Snapshot, V2SnapshotLanguage, V2SnapshotLanguageFields } from './v2-publish.types';
