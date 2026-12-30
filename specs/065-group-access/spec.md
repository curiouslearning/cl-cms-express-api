# Feature Specification: Group access and targeting

**Feature Branch**: `65-group-access` (from `origin/develop`; brought up to date on 29 Dec 2026)

**Created**: 2026-12-28

**Status**: Slice 1 is being built (george's decision of 29 Dec 2026, under "Clarifications"). Slice 2 waits for
Stephanie and Creesen to confirm the answers below, and for the parent app team's agreement on the contract.

**Input**: GitHub issue #65 ("F15 · Group access and targeting"): different groups get different content at the same
time. Decided: manifests are the unit, so a group is given a manifest (16 Dec 2026); Stephanie and Creesen own
targeting and maintain the groups (11 Dec 2026); write the spec now and bring its questions to them before the build
(28 Dec 2026). Roadmap: CMS Product Features, Stage 4, **F15** (ability A15).

**Issue**: #65 in curiouslearning/cl-cms-express-api; the folder number matches it.

**Requirements touched**: slice 1: new requirement **R-64** for groups and their manifests; **R-05** (group changes are session-only), **R-50** (the content copy carries groups), **R-52** (a manifest
given to a group cannot be deleted), **R-54** (group changes are a kind of record in the audit log). Slice 2: **R-31**, **R-32**, **R-33**, **R-34**, **R-40**, **R-54**, **R-55**.
Upheld without change: **R-43** (the CMS holds no learner data).

## How it works today

- Each language has one **language manifest**. Editors can also make **study, pilot and other** manifests of a language.
- A manifest moves Development → QA (promote) → Production (Publish only). Publish writes only language manifests. A
  promoted study manifest reaches the QA location and stays in QA for ever: nothing sends it to a phone.
- Published files are static JSON in a public bucket. Phones never call the CMS, and the files name no group.
- The parent app (`cl_parents_app_expo`, `main` on 2026-12-28) reads the old format, not v2 (#51; its issue #93, after
  its 2.0 release). It has no accounts, only a random id per install. It reads the Play Store install referrer once,
  and a link `?manifests=<id>,…` on the first open, which accepts **language** manifests only. A study's content is
  chosen today by making a separate build of the app.

So three of the roadmap's groups need different things:

| Roadmap group | What it is | Where it is handled |
|---|---|---|
| Release | Everybody not in a group | Already there: the language manifest. Not a stored group |
| QA | Testers with a QA build of the app | Already there: the QA state and QA location (R-55). Not a stored group |
| Research, pilot | Real families on the normal app who get other content | **This feature** |

## The design in short

1. A **group** is a named audience with a permanent **group code**. It lists at most one manifest per language. For
   any language it does not list, its phones get the normal content.
2. The CMS knows **what a group gets**, never **who is in it**. The phone holds the group code, received from a link
   or QR code.
3. Publish writes one small public file per group, next to the language files. A phone with a code reads its group's
   file; every other phone reads exactly what it reads today.

## Options and recommendations

### 1. What a group is, and where membership lives

| Option | For | Against |
|---|---|---|
| **A. A group code the phone holds, from a link or QR code (recommended)** | No learner data in the CMS; works offline after the first read; the group's manifest can change without a new link; usage reports can carry the code | Needs work in the parent app; a link can be passed on; the CMS cannot say how many phones are in a group |
| B. A list of device ids in the CMS | Exact membership | Breaks R-43 (no learner data); someone must collect the ids; phones would have to ask the CMS, or the list would be public |
| C. Accounts | Exact, and follows the person | The parent app has no accounts |
| D. The advertising campaign the install came from | The app already records it | Fixed at install; absent for sideloads and iOS; ties content to how an advert is named |
| E. A rule such as country or app version | Nothing to hand out | Too coarse for a school or a study arm; two rules can match one phone |
| F. A link that names a manifest directly, with no group | Closest to the app's link today | Changing the content means a new link for every phone; nothing in the CMS says who gets what |
| G. A separate app build per group (today's way) | Works now | A build, signing and install per group; needs a developer |

A does not exclude D later: a campaign link can carry the group code.

### 2. How a phone learns its manifest

| Option | For | Against |
|---|---|---|
| **A. One published file per group, not listed in `index.json` (recommended)** | Live files unchanged; other phones download nothing more; `schemaVersion` stays 2; codes are not listed anywhere public | Publish, the preview, rollback and the pack clean-up must learn two new kinds of file |
| B. An optional `groups` list in `index.json` | One file to read | Every phone downloads it; it publishes every group code |
| C. A CMS address that answers "which manifest for this code" | Changes at once, no Publish | Phones would depend on the CMS being up; targeting would bypass the human Publish |

### 3. Who may create groups and give manifests

| Option | For | Against |
|---|---|---|
| **A. Editors (`admin`, `user`), signed in; no tokens (recommended)** | The people who already edit and publish manifests; no new role; every change is logged | Any editor can change a study |
| B. Admins only | Fewer people | Stephanie and Creesen would need admin rights, which also cover users and game setup |
| C. A new "targeting" role | Exact | A fourth role in the API, web app and tokens, for two people |

### 4. The first slice

| Option | For | Against |
|---|---|---|
| **A. Groups and their manifests in the API, then one "Groups" screen (recommended)** | Small; changes nothing phones read; the owners can set up and check real groups | Reaches no phone yet, and the screen must say so |
| B. API only | Smallest | The owners cannot use it |
| C. Slice A plus the published files | Complete on the CMS side | Fixes a public file format before the parent app team agrees to it |

## User Scenarios & Testing *(mandatory)*

Stories 1 to 3 are slice 1. Stories 4 and 5 are slice 2. The parent app's part is outside this repository.

### User Story 1 - Set up a group and give it a manifest (Priority: P1, slice 1)

Stephanie creates the group "Pilot schools, north" with the code `pilot-north` and gives it the Hausa pilot manifest.

**Why this priority**: it is the feature: the CMS records which group gets which content.

**Independent Test**: create a group, give it a pilot manifest, read it back; publish and compare the published files
with a Publish before the group existed: the same apart from revision and time.

**Acceptance Scenarios**:

1. **Given** a signed-in editor, **When** they create a group with a name and a free code, **Then** it exists, open,
   at version 1, with no manifests.
2. **Given** a code any group has or had, **When** an editor creates a group with it, **Then** it is refused and the
   message says the code is taken.
3. **Given** an open group and a pilot manifest of Hausa, **When** an editor gives the manifest to the group, **Then**
   the group lists it under Hausa and the group's version goes up by one.
4. **Given** a group with a Hausa manifest, **When** an editor gives it another Hausa manifest, **Then** the new one
   replaces it: a group never has two manifests for one language.
5. **Given** a language manifest, **When** an editor gives it to a group, **Then** it is refused: a group gets that
   content by listing nothing for the language.
6. **Given** two groups, **When** an editor gives both the same manifest, **Then** both list it.
7. **Given** a manifest in Development, QA or Production, **When** it is given to a group, **Then** it is accepted, and
   the group shows the manifest's state.
8. **Given** two editors with the same group open, **When** the second saves over the first's change, **Then** it is
   refused with the current version.

---

### User Story 2 - Only the right people, and always on record (Priority: P1, slice 1)

**Why this priority**: targeting decides what real families get.

**Independent Test**: try every group write as a contributor, with a token and as an editor; read the audit log.

**Acceptance Scenarios**:

1. **Given** a contributor, or any token, **When** they change a group, **Then** it is refused (403) and nothing
   changes. Any member of staff who is signed in, and any token, can read groups; an outside reviewer (R-59) cannot.
2. **Given** an editor gives a manifest to a group, **When** an admin reads the audit log, **Then** one entry says who,
   when, which group and which manifest, and names the manifest it replaced when there was one.
3. **Given** a group's or a manifest's id, **When** an admin narrows the log to it, **Then** every time that group
   changed, or that manifest was given or taken away, is listed.

---

### User Story 3 - Close a group, and keep its manifests safe (Priority: P2, slice 1)

**Why this priority**: studies end, and phones keep their codes for years.

**Independent Test**: close a group and try to change it; try to delete a manifest it lists.

**Acceptance Scenarios**:

1. **Given** an open group, **When** an editor closes it, **Then** it is listed as closed, keeps its manifest list for
   the record, and takes no change except reopening.
2. **Given** any group, **When** someone looks for a way to delete it, **Then** there is none: its code stays taken.
3. **Given** a manifest an open or closed group lists, **When** an editor deletes the manifest, **Then** it is refused,
   naming the groups.
4. **Given** a language is deleted, **Then** its manifests go, as today, and so do their places in groups.

---

### User Story 4 - Publish sends each group its content (Priority: P1, slice 2)

**Why this priority**: until this, no phone can get a group's content.

**Independent Test**: publish with one group whose pilot manifest is in QA; read the bucket.

**Acceptance Scenarios**:

1. **Given** an open group with a pilot manifest in QA or Production, of a language this Publish sends, **When** an
   editor publishes, **Then** the manifest's file and the group's file are written, the language files and
   `index.json` hold what they would hold without the group, and a manifest in QA moves to Production.
2. **Given** the group's manifest is in Development, or has no game that would ship, or its language is not sent,
   **When** an editor publishes, **Then** the group's file leaves that language out, and the preview says why.
3. **Given** a study manifest in QA that no open group lists, **When** an editor publishes, **Then** it is not
   published and stays in QA, as today.
4. **Given** a closed group, **When** an editor publishes, **Then** its file lists no languages, so its phones return
   to normal content.
5. **Given** groups whose content would change, **When** staff read the preview, **Then** it lists each group's changes
   apart from the changes for everybody.
6. **Given** a pack only a group's live manifest uses, **When** an editor cleans up old versions, **Then** the pack
   is kept.
7. **Given** a rollback to a revision made before a group existed, **When** it runs, **Then** that group's file is
   written with no languages, so its phones follow the rollback too.

---

### User Story 5 - The parent app team has a contract to build from (Priority: P2, slice 2)

**Acceptance Scenarios**:

1. **Given** the parent app contract, **When** the team reads it, **Then** it describes the group file, the manifest
   file, what to do with an unknown code and what to report, with samples made by the CMS's own Publish.
2. **Given** an app that knows nothing about groups, **When** it reads the published files, **Then** nothing it reads
   has changed.

### Edge Cases

- **A phone has a code the CMS never published** (a typing mistake, or a group not published yet): the file is
  missing, the phone shows normal content and tries again later.
- **A group's code is shared outside the group**: anyone who has it can get the content. Codes are not secrets.
- **A group lists no manifest**: allowed. Its phones get normal content but can be told apart in usage data, which is
  what a comparison group needs.
- **An editor changes a manifest a running study uses**: today's rule applies, so the change ships at the next Publish
  by anyone. See S5 below.
- **A manifest given to a group is moved back from QA**: allowed. The group keeps it, and Publish leaves it out.
- **A deployment without this feature is put back** (slice 2): a rollback to a revision that holds group files is
  refused by the older version, which knows only language files. The plan says how the release avoids being stuck.

## Requirements *(mandatory)*

### Functional Requirements, slice 1

- **FR-001**: A group MUST have a name, a description, a code, a status (open or closed), a version raised by each
  change that changes something, and who created and last changed it and when.
- **FR-002**: A code MUST be 3 to 32 lower-case letters, digits and single inner hyphens, unique among all groups ever
  made, and never changed.
- **FR-003**: A group MUST list at most one manifest per language, and only study, pilot or other manifests. Giving a
  second manifest of the same language MUST replace the first.
- **FR-004**: One manifest MAY be given to several groups, in any manifest state. Giving it MUST NOT change the
  manifest, its version or its state.
- **FR-005**: Only editors with a signed-in session MUST be able to change groups. Staff who are signed in, and
  tokens, MUST be able to read them; an outside reviewer (R-59) MUST NOT. No token MUST change a group.
- **FR-006**: A change based on an older version MUST be refused, naming the current version.
- **FR-007**: A closed group MUST refuse every change except reopening. No group MUST ever be deleted.
- **FR-008**: Deleting a manifest a group lists MUST be refused, naming the groups. Deleting a language MUST remove its
  manifests from groups.
- **FR-009**: Each stored change MUST be one audit entry holding the group's id and, when a manifest is given or taken
  away, the id of each manifest involved. A request that changes nothing MUST leave no entry. The log MUST offer
  groups as a kind of record.
- **FR-010**: The CMS MUST NOT store anything about who or which device is in a group. The Groups screen MUST say not
  to put people's names in a group's name or description.
- **FR-011**: Nothing in slice 1 MUST change what Publish, the preview or a rollback does, and the Groups screen MUST
  say that groups do not reach phones yet.
- **FR-012**: The content copy MUST carry groups and what they list.

### Functional Requirements, slice 2

- **FR-020**: Publish MUST write a file for every group and one for every manifest an open group lists that ships. A
  manifest ships when it is in QA or Production, has a game that would ship, and its language is in this Publish.
  A listing whose manifest no longer exists MUST be left out and logged, never fail the Publish: the release before
  this one does not know groups, so while it still runs beside the new one, or after a roll back to it, it can delete a
  manifest a group lists.
- **FR-021**: The files for everybody MUST NOT change because groups exist, and MUST NOT name a group.
- **FR-022**: A manifest written for a group MUST move from QA to Production by the same rule as a language manifest
  (only at the version published).
- **FR-023**: A group's file MUST hold its code and, per language, the manifest's id, version and file. It MUST NOT
  hold the group's name or description.
- **FR-024**: The preview MUST show each group's changes, and each language left out with the reason.
- **FR-025**: The packs of a live or recent group manifest MUST be protected from clean-up as a language file's are.
- **FR-026**: A rollback MUST put back group files with the rest, and write a file with no languages for each group the
  earlier revision did not have.
- **FR-027**: The Publish's audit entry MUST name the groups it sent and the manifest and version of each.
- **FR-028**: The parent app contract MUST describe the files before this slice is released.

### Key Entities

- **Group**: a named audience with a permanent code. Holds no members.
- **Group manifest**: "this group gets this manifest for this language".
- **Group code**: the text a phone holds. Public, not a password.

## How groups meet manifest states and Publish

| Manifest state | Given to a group | Reaches the group's phones |
|---|---|---|
| Development | Allowed | No |
| QA | Allowed | At the next Publish, which makes it Production. QA builds see it now, as today |
| Production | Allowed | Yes, and later edits ship at the next Publish |

Changing which manifest a group gets is itself sent at the next Publish. There is still one Publish button: a Publish
for everybody also sends what is ready for groups, and the other way round (as decided for QA on 19 Dec 2026).

## What A/B tests (#66) need from this

- Two groups at once with different manifests of one language, one of which may list nothing (normal content). In.
- A permanent code, and the manifest's id and version in the published files, so usage can be tied to them. In.
- Usage data that carries the code and the manifest id. **Outside the CMS**: parent app and analytics.
- Splitting phones between two groups. By hand with two links needs nothing more. A random split needs a rule the
  parent app applies; that is designed in #66.
- A normal-content comparison group changes whenever the language changes. A test that needs fixed content gives the
  comparison group its own copy as a manifest.

## What cannot be decided inside this repository

1. **How a phone gets a group code**: the link's shape, whether it survives a Play Store install, whether a phone that
   already has the app can join, and typing a code by hand. Parent app, and Coach App for shared links (their issue
   #88, being agreed the week of 28 Dec 2026).
2. **When the parent app reads v2 at all** (#51; its issue #93, after 2.0). Until then no group reaches a phone.
3. **Whether the app keeps, changes or drops a code**, and what happens to content already on the phone.
4. **What usage data records** (code, manifest id and version), and how it lines up with the cohorts analytics already
   keeps.
5. **Consent, study design and who is invited**: Stephanie and Creesen.

## Success Criteria *(mandatory)*

- **SC-001**: An editor can create a group and give it an existing manifest in under two minutes, without a developer.
- **SC-002**: For every group, staff can say which manifest it gets in each language, and who last changed that, from
  the CMS alone.
- **SC-003**: With slice 1 live, the files a Publish writes are the same as before it, apart from revision and time.
- **SC-004**: The CMS holds no name, device id or phone number of any group member.
- **SC-005** (slice 2): Two groups and the general public receive three different contents for one language from one
  Publish.
- **SC-006** (slice 2): A phone in no group downloads nothing more than it does today.

## Assumptions

- Tens of groups, not thousands; a group lists a few languages.
- Stephanie and Creesen have, or will get, an editor role in the CMS.
- The same public visibility accepted for QA files is accepted for group files. **Not yet asked**: see O3.

## Clarifications

### Session 2026-12-29 (a person's decision: george)

- Q: Build slice 1 before Stephanie and Creesen answer? → A (**george, 29 Dec 2026**): Yes, on this spec's recommended
  answers: S1 to S9 and O1 to O5 as recommended. The first slice is option A (groups and their manifests in the API,
  then one Groups screen). Who may change groups is option A (signed-in editors, no tokens).
- Slice 1 changes nothing phones read: a Publish writes the same files as before (SC-003).
- Stephanie and Creesen confirm the answers before slice 2 starts. Until slice 2 is live, the Groups screen says plainly
  that groups do not reach phones yet.
- Slice 2 (published files, and the lock on a study's manifest that S5's answer adds) is not built.

### Session 2026-12-30 (a person's decision: george)

- Q: Does a closed group keep blocking the delete of a manifest it lists? → A (**george, 30 Dec 2026**): Yes, confirmed;
  the code stays as it is. The refusal says what to do: reopen the group, take the manifest away and close it again.

### Session 2026-12-29 (the agent's answers, from the documents as they are now)

- Q: Which ids does this take now that `develop` moved? → A: Requirement **R-64** and web screen **S41**.
- Q: Which number has the migration? → A: `0048` was set aside for it, with 0046 and 0047 for other open branches. The
  repository's own check (`checkMigrations`, `npm test`) refuses a number that is not the migration's place in the
  journal, so on this branch it was `0046_groups` until #178 and #40 were merged in; it is `0048_groups` since the merge
  of 30 December, made again by the steps under "Merging the migration", with the same SQL.
- Q: Do outside reviewers (R-59, new since this spec) read groups? → A: No. They see S39 and nothing else.
- Q: A change that changes nothing, such as giving a manifest the group already has? → A: 200 at the same version, and no
  audit entry (FR-009).
- Q: In which order are a closed group and an old version checked? → A: The version first, so an editor whose page is out
  of date is told to load the group again, and then sees that it is closed.
- Analyze (slice 1): 12 of 12 slice 1 requirements have a task (FR-001 to FR-009, FR-011 and FR-012 in the API; the
  notices of FR-010 and FR-011 are the web part), no critical finding. Two gaps, answered here:
  - Q: May a group get a manifest of a retired or draft language? → A: Yes. The state and the language decide what ships,
    not what can be prepared.
  - Q: May two groups have the same name? → A: Yes. The code tells them apart, and every list shows it.
- Q: Can a manifest listed by a closed group ever be deleted? → A: Yes, after reopening the group and taking the
  manifest away; the refusal says so.

### Session 2026-12-28 (every answer is the agent's assumption, not a person's decision)

- Q: Are QA and release stored as groups? → A (assumption): No. QA is a manifest state with its own location, and
  release is the language manifest. Storing them again would give two answers to one question.
- Q: Where is membership kept? → A (assumption): On the phone, as the group code. R-43 rules out device or person
  lists in the CMS, and the parent app has no accounts.
- Q: What does a group get for a language it does not list? → A (assumption): The normal content. A group is a
  difference from normal, so new languages reach it without extra work.
- Q: Can a phone be in two groups? → A (assumption): No, one at a time; two could name different manifests for one
  language. The parent app enforces it.
- Q: Who may change groups? → A (assumption): Editors with a session. No MCP tool writes groups.
- Q: Can a group be deleted? → A (assumption): No, only closed. Phones keep a code for years; reusing one would send
  a new study's content to an old study's families.
- Q: What do phones of a closed group get? → A (assumption): Normal content, from the next Publish.
- Q: Must a manifest reach a state before it can be given to a group? → A (assumption): No. The state decides whether
  it ships, so targeting can be prepared early.
- Q: Is a manifest frozen while a group uses it? → A (assumption): No, the 19 Dec decision stands (Production stays
  editable). S5 asks whether studies need more.
- Q: Can a group get a language that is not public yet? → A (assumption): Not in this feature: a group's language must
  be in the Publish. S6 asks.
- Q: Does a group have start and end dates? → A (assumption): No. Publish is a person's act, so a date could not take
  effect by itself.

## Questions to confirm before slice 2

george took the recommended answers for slice 1 on 29 Dec 2026; the people named here confirm them before slice 2.

For **Stephanie and Creesen** (recommended answer after each):

- **S1**: Which groups do you need first, and for which languages? *Recommended: one pilot group and one research
  group, one language each.*
- **S2**: May people join a group by opening a link or scanning a QR code we give them, with no list of members in the
  CMS? *Recommended: yes.*
- **S3**: Once a phone is in a group, does it stay there until you close the group or give it another link?
  *Recommended: yes, and only one group at a time.*
- **S4**: For languages you have not set for a group, should its families see the normal content? *Recommended: yes.*
- **S5**: Must a study's content stay exactly the same while the study runs? *Recommended: yes; slice 2 then adds a
  lock on manifests a study is using.*
- **S6**: Does a pilot ever need a language that is not public yet? *Recommended: not in the first version.*
- **S7**: When a study ends, should its families return to the normal content? *Recommended: yes, at the next Publish
  after you close the group.*
- **S8**: May any CMS editor change groups, with every change logged, or only the two of you? *Recommended: any
  editor.*
- **S9**: To compare two versions, will you choose who gets which by handing out two links, or should phones be split
  at random? *Recommended: two links first; random splitting is planned with A/B tests (#66).*

For the **owner**:

- **O1**: Release slice 1 although groups reach no phone until the parent app reads v2? *Recommended: yes, with the
  notice on the screen.*
- **O2**: Ask, in the coach-link meeting (parent app issue #88), that links may carry an optional group code?
  *Recommended: yes; it is cheapest before the link format is fixed.*
- **O3**: Is it acceptable that group files are in the public bucket, readable by anyone who has the code?
  *Recommended: yes, as for QA; the files hold no name of the study or its members.*
- **O4**: Do Stephanie and Creesen have CMS accounts with an editor role? *Recommended: give both the `user` role.*
- **O5**: Who asks the parent app and analytics owners to report the group code and manifest id? *Recommended: one
  parent app issue, opened with slice 2; #66 cannot start without it.*

An answer that changes the design: S2 "no", S3 "several groups", S6 "yes" or S9 "at random". S5 "yes" and S8 "only us"
add to it.

## Merging the migration

Done on 30 December 2026: the migration is `0048_groups`. Other open branches also add a migration, so whichever merges
later makes its own again. The steps:

1. Delete `drizzle/0046_groups.sql` and `drizzle/meta/0046_snapshot.json`; keep a copy of `drizzle/down/0046_groups.sql`.
2. Merge `develop`, keeping `develop`'s side of `drizzle/meta/_journal.json` and its snapshots whole.
3. `npm run db:generate -- --name groups`. The SQL must be the one `0046_groups.sql` had; the number is `0048` once 0046
   and 0047 are on `develop`.
4. Put the down back under the new number, with the number in its header, and correct every count or "last migration" in
   `rollback.db.feature`, `docs/migrations.md` and DEVSPEC 33.
5. `npm test -- src/shared/db`, then `npm run test:db` (up, down, up).

No database outside a test run had `0046_groups`, so nothing applied is edited.

## Out of scope

- A/B tests as paired manifests, and random splits (#66).
- The parent app's changes, and usage reporting.
- Making links, QR codes or app builds for a group.
- Copying a manifest's games into a new one. A new study manifest starts empty today; worth its own issue if studies
  are mostly "the normal list with one change".
- Choosing which languages or groups one Publish sends.
