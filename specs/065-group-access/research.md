# Research: Group access and targeting

Read on 2026-12-28 at `2f02af71` (API), `ae8a143` (web) and parent app `main` `984c073`.

## R1. Membership stays on the phone

- **Decision**: a permanent group code, held by the phone.
- **Rationale**: R-43 allows only content, language assets and staff accounts in the CMS. The parent app has no
  accounts; its only identity is a random id per install (`lib/userId.ts`).
- **Alternatives**: spec, "Options and recommendations", 1.

## R2. The parent app today

- It reads the old format; v2 is its issue #93, after 2.0.
- `lib/deepLinkManifests.ts` reads `?manifests=<id>,…` from the link that opened the app, on the first run only, and
  looks ids up among `language` manifests. A study manifest's id would be skipped.
- `lib/installReferrer.ts` keeps the Play Store referrer once per install, with the campaign.
- `lib/study.ts`: a study is a build variant with its manifest built in.
- Usage documents carry app version, country, language and campaign (`lib/crEvents/stamps.ts`). They carry no
  manifest id or group code.
- Analytics keeps its own cohorts (rules, lists or unions of installs) in the warehouse, unrelated to the CMS.
- **Consequence**: the smallest app change is one more link parameter, one stored value, one extra file read, and one
  more field in usage documents. That estimate is ours; the team has not been asked.

## R3. A file per group, not in the index

- **Decision**: `static/v2/groups/<code>.json` and `static/v2/manifests/<id>.json`.
- **Rationale**: the contract (section 10) allows additions within `schemaVersion` 2, and new files change none it
  lists. The bucket cannot be listed (section 9.4), so a code is found only by knowing or guessing it.
- **Alternatives**: a list in the index (publishes every code); a CMS endpoint (phones depend on the CMS, and
  targeting skips the human Publish).

## R4. Closing and rolling back without deleting files

- **Decision**: every group has a file from its first Publish on. A closed group's file, and after a rollback the file
  of a group the restored revision lacks, lists no languages.
- **Rationale**: Publish deletes no language file; phones ignore old ones because the index stops listing them. Group
  files are in no index, so a file left behind would keep serving old content.

## R5. The previous image

- `revisions.service.ts` refuses to roll back to a stored set holding anything but the index and language files, and
  `revisions.references.ts` protects only packs named by language files.
- **Decision**: release the reading side (2a) before anything writes group files (2b).

## R6. Audit

- **Decision**: no new audit kind. Every REST write is already a `change` entry holding its path ids (DEVSPEC 40.3).
- **Consequence**: the manifest id must be in the path, since bodies are never recorded. Hence
  `PUT /api/groups/:id/manifests/:manifestId`; the language comes from the manifest.
- Slice 2's Publish entry gains the groups (FR-027), which needs a nullable column.

## R7. Naming

- "Group" in the issue, the roadmap and the screen, so "group" in the code. "Cohort" is taken by analytics.
