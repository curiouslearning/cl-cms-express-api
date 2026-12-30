# PRD — Curious Learning CMS

**Status:** v0.40 (Git Issue #41) · **Last updated:** 2026-12-30
**Trace targets:** DEVSPEC v0.56 · UISPEC v0.1 · TESTSPEC v0.60

This document is the source of truth for why the Curious Learning CMS exists, who uses it and what it must do. It
covers the whole product: the API (`cl-cms-express-api`) and the web app (`cl-cms-react-app`). Behaviour in detail is
in each repo's DEVSPEC, screens in the UISPEC, and checks in the TESTSPEC; all three cite the requirement ids (R-01…)
defined here. The web repo's PRD is derived from this one and uses the same ids.

Written from reading the code at API `934e6fe` and web `4614e2f` (both `origin/main`); not checked by running the app,
except where a section says so. UI text (R-47 to R-49, Git Issue #43) was added on 2026-12-10 from the code of
`specs/043-ui-text` in both repos. Copying content between environments (R-50, Git Issue #84) was added on 2026-12-11
from `specs/084-content-copy` in the API repo.

---

## 1. Summary

The Curious Learning CMS is the internal tool Curious Learning staff use to manage the content of its literacy apps
for children. Staff use it to:

- manage **languages** and each language's **library** (letters and their sounds, phonemes, syllables, words,
  sentences, with pictures and recordings), including the parent app's own **UI text** in each language;
- upload **games** as ZIP packs in three tiers (engine, core or book, language pack), keep their versions, and edit
  each game's **gameplay data** against a schema the CMS owns;
- say what each game needs from a language (**asset requirements**) and check languages against it;
- decide which apps each language shows, and **publish** per-language JSON files that the Curious Reader parent app
  downloads from a public bucket.

It has a REST API, a single-page web app, and an MCP server so AI assistants can do editor work with a staff
member's token. Only a test environment exists today.

## 2. Why this exists

- Curious Learning is a non-profit that makes literacy apps for children. Curious Reader (the "parent app") is the
  Android and iOS app that runs its games offline (`docs/game-developer-spec/game-developer-spec.md`).
- Content used to be pushed by developers through an older system (`Curious-Learning-Deploy`, its admin page and MCP
  server). The CMS replaces it so staff can add languages, upload games and publish without a developer
  (`specs/032-revisions/spec.md`, web `README.md`).
- Games used to bundle each language's letters, words and recordings inside their language packs. The CMS moves that
  material into one per-language library that games draw from (`specs/019-language-library`,
  `specs/041-activity-library`).
- Editors work alongside AI assistants, which need the same powers through MCP, limited by the same roles
  (`specs/021-library-mcp-tools`, `specs/025-claude-connector`).

## 3. Who uses it

| User | Role name in code | What they do |
|---|---|---|
| Administrator | `admin` | Everything, including users, schema apps, asset requirements and all tokens |
| Editor | `user` (shown as "User"; "editor" in code and docs means admin or user) | Everything except user administration and admin-only game setup |
| Contributor | `contributor` | Reserves slugs and creates previews; read-only elsewhere; own tokens, whose `upload` tokens upload packs (signed in to the CMS, a contributor no longer uploads, Git Issue #83) |
| Outside reviewer | `asset-reviewer`, `game-reviewer` | Reads the assets, or the games, of the languages an admin gave them, and nothing else (R-59). Off until `REVIEWERS_ENABLED` is switched on and an admin adds one: nobody from outside is let in before the owner says so after cutover |
| AI assistant | a staff member's MCP token (`upload` or `edit`) | Calls MCP tools as its owner, never above the owner's role; an admin's `edit` token also calls the admin tools for game setup |
| Game developer (outside team or its AI) | none (public) | Reads the game developer spec; uploads through a staff token (an `upload` token is enough) |
| Curious Reader app | none (public) | Reads published files, packs, icons and public content documents |

Roles are defined in `src/shared/auth/auth.ts` (`STAFF_ROLES`, `REVIEWER_ROLES`). Everyone is on an
allowlist; there is no self sign-up.

## 4. Goals and non-goals

**Goals**

- G1. Staff manage languages and language libraries without developer help.
- G2. Games are uploaded, versioned and checked in one place, with gameplay data validated against a schema.
- G3. One Publish action makes changes live for app users, with a preview, history and rollback.
- G4. AI assistants can do editor work through MCP with the same rules and permissions as the web app.
- G5. The system is safe to change: validated input, one error format, reversible migrations, test gates.

**Non-goals (as built)**

- No learner data. The CMS holds content, language assets and staff accounts only.
- The CMS does not build games. Engines, cores and language packs are built outside and uploaded as ZIPs.
- No device-facing API beyond public files and public content documents (`docs/openapi.yaml`, "Not in this version").
- No production environment yet; only test builds and deploys (`docs/deploy.md`).
- No tool publishes, promotes or demotes through MCP (`specs/036-game-library-mcp-tools`), or approves UI text
  (`specs/043-ui-text`).

## 5. Product surfaces

| Surface | Where | Notes |
|---|---|---|
| REST API | `cl-cms-express-api`, contract `docs/openapi.yaml` | Mount table and access levels in `src/app.ts` (`public`, `signed-in`, `session`, `token`) |
| Web app | `cl-cms-react-app`, routes in `src/app/routes.tsx` | Menu groups: Language library (Languages, Library, UI text), Games (Game library, Content versions, Upload content), Release (Publish), Advanced (MCP & developer tools, Users) |
| MCP server | `POST /api/mcp`, tools in `docs/mcp-tools.md` (72 tools) | Token only; Claude connects through the OAuth connector (`docs/claude-connector.md`) |
| Published files | public content bucket | `static/v2/index.json`, `static/v2/languages/<code>.json`, `static/packs/<id>/…`, `static/icons/<id>.png` |
| Public reads | `/api/public/*` | Gameplay documents, letter pictures, sound and word audio, the developer spec |
| Operator tools | `npm run db:*`, `node dist/db.js …` | Migrate, seed, status, rollback, one-off backfills |

## 6. Requirements

Each requirement says what the product must do and which surface delivers it. "Partly built" says what exists today.
Two publish models exist side by side: the **v2 model** (§6.8, current) and the **old model** (§6.9, kept in the API,
hidden or read-only in the web app).

### 6.1 Sign-in, roles and access

| ID | Requirement | Delivered by |
|---|---|---|
| R-01 | Staff must sign in with a Google account through Firebase, and only emails on the allowlist get a session; the allowlist and role are re-checked on every request. A sign-in must end 14 days after it was last used (each use renews it; decided 11 Dec 2026, Git Issue #70). A mock sign-in is the default provider for development and tests; a production start refuses it unless `ALLOW_MOCK_AUTH` is set. | API `session`; web `auth` |
| R-02 | Every operation must be limited to the roles allowed for it (admin, user, contributor; the reviewer roles only where an operation is opened to them, R-59), and the web app must show and route only to what the signed-in role may use. | API all routes (`requireRole`); web `auth` (`RequireRole`, menu) |
| R-03 | An admin must be able to add staff to the allowlist, change their role and remove them; removal must deactivate the user and keep their stable id, and re-adding the email must bring back the same user. An admin must not demote or remove themselves, and two admins changing each other at once must leave one (Git Issue #61). The admin must be able to see every user, active or deactivated, with which each is and when a deactivated user was removed (Git Issue #117). **Partly built:** the API lists deactivated users; the web Users page shows them once the web half of Git Issue #117 merges. | API `users`; web `users` |
| R-04 | Each staff member (never a reviewer, R-59) must be able to create, list and revoke personal MCP tokens with an `upload` or `edit` permission, shown in full only once; a token must act as its owner, capped at `user` (edit) or `contributor` (upload); a contributor may create only `upload` tokens, and admins must be able to list and revoke everyone's tokens. A token must stop working 90 days after it is created (it is not renewed; revoking ends it sooner), show when it ends, and be the only token with its hash. An `upload` token may do on REST what a contributor may, and upload packs (a contributor signed in to the CMS no longer may, Git Issue #83), and on MCP call the read and slug reservation tools; library media writes need an `edit` token (Git Issue #70). An `edit` token whose owner is an admin, read at each call, may also call the MCP admin tools (R-22, R-23, R-26); every other token neither sees nor can call them, and REST's admin-only routes still refuse every token (Git Issue #113). | API `mcp-tokens`; web `tokens` |
| R-05 | User and token management, publishing, rollback, promote or demote, promoting a manifest to QA or moving it back (R-55), changing groups (R-64), approving UI text, old-model rebuild requests, deleting a version, removing superseded versions and creating a preview must require a signed-in session and refuse bearer tokens with 403. Accepting or discarding a gameplay document's draft (R-56) or a library media draft (R-58), and activating a schema version (R-23), require a signed-in session too. Nothing a token does may reach the apps before a signed-in person publishes or accepts it: a token's gameplay document is a draft (R-56, Git Issue #120); a token's letter picture or recording is a draft, and a token may not remove one the apps are served (R-58); a token may save a schema version but not activate one, nor save an app's first version, which would be active at once (R-23); a contributor signed in to the CMS no longer uploads, while editors, admins and tokens (an `upload` token whoever owns it) still do, and the files an upload extracts to the public content store under the new version's id before any Publish are accepted by the product owner's decision of 22 Dec 2026 (R-18, Git Issue #83). **Built**, except one path left for the removal of the old publishing flow (Git Issue #45): a token's edit still schedules an old-model rebuild. | API `users`, `mcp-tokens`, `revisions`, `publishing`, `content-items`, `library`, `apps` |
| R-59 | An outside reviewer must have a limited sign-in (F18, Git Issue #61). An asset reviewer and a game reviewer are separate roles; an admin lets one in on the allowlist, with the languages they cover, and that is the only way in: no seed or start-up step adds one, and no environment lets an admin do it until `REVIEWERS_ENABLED` is switched on there (off by default; only once the previous release also knows these roles, because an older image treats a stored reviewer as an editor). Becoming a reviewer, or staff again, must delete the person's tokens; deleting a language must take it from every reviewer. A reviewer must read only the letters, words, syllables and sentences (asset reviewer) or the published games (game reviewer: those the live revision holds, as they were published, whatever staff changed since) of their languages, never which games use an asset; must be refused every other signed-in operation, including any added later, until it is opened to them on purpose; and must not create or use an MCP token. **Partly built:** the assignment of named items (Git Issue #62) is to come, and until then a reviewer sees all of their languages. | API `review`, `users`, `src/shared/auth`; web `review`, `users`, `auth` |

### 6.2 Languages

| ID | Requirement | Delivered by |
|---|---|---|
| R-06 | Editors must be able to create, list, read and edit languages (immutable code, tag id, names in English and native, description, script, direction), and see each language's library counts and game counts. | API `languages`; web `languages`; MCP |
| R-07 | Each language must have a status (`draft` "In setup", `active`, `retired`) that moves only along the allowed transitions served by the API; retired languages are hidden from pickers but keep their content. | API `languages`; web `languages`, `current-language`; MCP |
| R-08 | Editors must be able to seed a `draft` language with the template language's (English) words and sentences, and running it again must not duplicate rows. | API `languages` (workflow `src/workflows/seed-language-from-template.ts`); web `languages`; MCP |
| R-09 | A language must be deletable only when it has no content packs, library assets (UI text included), kept recordings (R-60) or gameplay documents; otherwise the answer is 409 and suggests retiring it. | API `languages`; web `languages`; MCP |

### 6.3 Language library

| ID | Requirement | Delivered by |
|---|---|---|
| R-10 | Editors must be able to create, read, edit and delete a language's graphemes (with their sounds), phonemes, syllables, words (with ordered segments) and sentences; every asset gets a stable key `<language>.<type>.<slug>` that is never reused. | API `phonics`, `library`; web `library`, `graphemes`, `words`; MCP |
| R-11 | Editors must be able to attach, replace and remove a letter's picture and the recordings of sounds, words, syllables and sentences, within type and size limits; a replaced or removed recording is kept (R-60); files are served to signed-in staff, and letter pictures and sound, word, syllable and sentence audio also at public URLs for games. | API `phonics`, `library`; web `library`; MCP |
| R-12 | The CMS must list where each library asset is used and must refuse to delete an asset that is still referenced (409 `REFERENCED`). | API `phonics`, `library`; web `library`; MCP |
| R-13 | Staff must be able to browse one language's library: summary counts (a UI text without a recording is not counted as missing audio), lists filtered by type, review state (R-61) and other filters, and one asset's detail; the web app keeps a current language chosen in the top bar. | API `library`; web `library`, `current-language`; MCP |
| R-14 | Editors must be able to take an immutable snapshot of a language's library, UI text included (skipped when nothing changed), and staff must be able to list and read snapshots and to play the recordings one pointed at, whatever was replaced, removed or deleted since (R-60). **Partly built, by decision (#78, 2026-12-28):** the web app takes snapshots; listing and reading them has no screen until after cutover (REST and MCP). | API `library`; web `library`; MCP |
| R-15 | An AI assistant with an edit token must be able to bulk-import library assets (UI text translations too, written as drafts; English comes only from the app's file) with a dry-run plan first, then an apply that runs under a concurrency limit. | MCP (`library_upsert_assets`) |
| R-47 | Editors must be able to import the parent app's English UI text file (a preview first, then one import that keeps the file's order and keeps strings the file lacks) and to write each language's translations of it under the app's keys; a translation must keep the English `{placeholders}` and record the English it was made from, may have a recording, and gets a stable library key and a place in snapshots like other library assets, but UI text never reaches published files or game requirements. | API `library`; web `ui-text`; MCP |
| R-48 | A translation must be a draft until an editor signed in to the CMS approves it, recording who and when; rewording makes it a draft again, and a change of its English makes it out of date until it is reworded or approved as it is. Staff must see, for every language except English and retired ones, how many strings are missing, draft, out of date and approved. | API `library`; web `ui-text`; MCP (what a language still needs) |
| R-49 | Anyone signed in must be able to download a language's file for the parent app (`<code>.json`): every English key in the English order, with the approved and up-to-date translation where there is one and the English elsewhere. It is not public and not part of Publish; it reaches phones when a developer adds it to the app. | API `library`; web `ui-text` |

### 6.4 Games: engines, packs and versions

| ID | Requirement | Delivered by |
|---|---|---|
| R-16 | Any signed-in role must be able to reserve engine slugs and core (book) slugs permanently, and list them. | API `engines`; web `upload`; MCP |
| R-17 | Editors must be able to set each engine's orientation and whether it can be played offline (`cacheable`), and staff must be able to list engines and their cores. | API `engines`; web `inventory`; MCP |
| R-18 | Editors and admins (with a session or a token) and any `upload` token (game developers' tokens keep working) must be able to upload; a contributor signed in to the CMS may not (Git Issue #83). They must be able to upload engine, core and language-pack ZIPs as numbered versions, with an optional idempotency key and size limits; a language pack needs a PNG icon; each upload is extracted file by file, with a manifest, into the public content store. An engine upload's answer says what became of a schema file in its ZIP (R-23). | API `content-items`; web `upload`; REST with a token |
| R-19 | Staff must be able to list every uploaded version and its notes; editors must be able to edit version notes, and editors with a session must be able to delete one version (a second confirmation when the live revision uses it; never a version a manifest pins, which is refused naming those manifests) and remove superseded versions after a preview (a pinned version is never superseded). Each version names the manifests that pin it. **Partly built, by decision (#78, 2026-12-28):** the superseded clean-up is done through the REST API only; there is no web screen and no MCP tool for it. | API `content-items`; web `inventory`; MCP (list, read, notes) |
| R-20 | Staff with a session must be able to preview an uploaded language pack in the browser through a 30-minute capability URL served in a sandbox without the session. Only language packs can be previewed; the preview layers the engine, the book and the language pack, and picks the engine and book versions by the old model's channel (R-35), not by the rule Publish uses. The API rewrites paths in the entry page and adds a script that passes console messages to the web app. | API `previews`; web `preview`, `inventory` |
| R-21 | Staff must be able to read the uploaded engines, books and language packs as one three-tier tree with per-engine and per-language detail. **Partly built:** the API read model exists (`/api/activity-library`); no web screen uses it. | API `activity-library` |

### 6.5 Gameplay data and schemas

| ID | Requirement | Delivered by |
|---|---|---|
| R-22 | An admin must be able to register a schema app (name, URL) and link it to at most one engine, and anyone signed in must be able to read an engine's schema. An AI client with an admin's `edit` token must be able to do the same through MCP (Git Issue #113). **Partly built:** the engine link and `GET /api/engines/{slug}/schema` exist in the API; the web app does not show or set the link. | API `apps`, `engines`; web `apps`; MCP (read; admin tools) |
| R-23 | An admin must be able to design a schema in the builder (live checks, breaking-change warnings), save it as an immutable numbered version, import a JSON Schema, and activate one version per app; activation is refused while a document lacks a version for it, and every activation is recorded. An AI client with an admin's `edit` token must be able to check, import and save schema versions through MCP (the builder stays in the web app; Git Issue #113), but not activate one or save an app's first version: activation is a signed-in admin's act (R-05, Git Issue #83). A schema file (`content-schema.json`) inside an uploaded engine ZIP must be read strictly as untrusted input and kept as a proposal for the schema app linked to the engine, which anyone signed in can read and only an admin saves as a version or dismisses; no upload saves or activates a schema version (Git Issue #119). | API `apps`, `content-items`; web `apps`; MCP (admin tools) |
| R-24 | Editors must be able to create, edit and delete gameplay documents (one per name and language), each save stored as an immutable content version validated against a schema version, with references to library items (letters, sounds, words, syllables and sentences) checked in that language and resolved; editors can prepare a version for another schema version and re-resolve references, and create another language's version of a document from that language's library (R-57). A version written with a token is a draft until a person accepts it (R-56). **Partly built:** syllable and sentence references exist in the API (Git Issue #114); the web app's schema builder and content form do not offer them yet. | API `apps`; web `apps`; MCP |
| R-25 | The live gameplay document for an app's active schema version must be readable without credentials from any origin, and never with an unresolved reference or a draft (R-56). | API `apps` (`/api/public/contents/{id}`) |
| R-56 | A gameplay document version written with a token (an AI client through MCP, or REST with a bearer token) must be a draft: never live and never served to the apps, until a person signed in with a session, with an editor role, accepts it, which checks it again against its schema version and its library references and makes it the live version, or discards it. A document holds at most one pending draft per schema version (a newer one replaces it); accepting and discarding record who did it and when. A token's write must never make a version live by another path either (it adopts nothing: a document stored before versioning stays served as it is). A document a token creates is a proposed document: it is not a document of the app (not listed by default, not counted, never blocking a schema activation, never published, its public URL not serving it) until an editor accepts its draft. A token may rename a document, but not move it to another language or delete any document but a proposed one. A language version generated from the library (R-57) is a draft too, whoever asks for it, a person signed in included. Editors must see a document's drafts plainly as drafts. Drafts are stored apart from the versions, so a CMS image rolled back to the previous release cannot see or serve one. **Partly built:** the API is built (Git Issue #120); the web app shows drafts with Accept and Discard once the web half of Git Issue #120 merges; who accepted or discarded a draft is on the version, and accepting, discarding and a token's draft writes are `change` entries in the audit log (R-54, Git Issue #118); a token cannot activate a schema version (R-05, Git Issue #83). | API `apps`; web `apps`; MCP |
| R-57 | An editor (with a session or an `edit` token, through REST or MCP) must be able to create another language's version of a gameplay document: the source document's live version for a schema version is copied, and each library reference is filled with the target language's item of the same type whose library key has the same slug (a sound: the target sound of the same-key letter and phoneme), or with the item the caller chooses for that source item. A key with a collision suffix (`-2`, `-3`, …) on either side, or a slug several target items share, must never be filled by itself: it is listed as needing a choice, with the items it could be, and only the caller's choice fills it. Every reference that cannot be filled must be listed (its place, kind and the source item's text) and counted per asset type, and then nothing is stored; a dry run answers the same without storing. Every answer must list each filled reference with the source and target texts, so a reviewer can check each pairing, and name the target document's draft waiting for review, which storing replaces. When every reference is filled, the result must be checked like any save and stored only as a pending draft (R-56) of the target language's document with that name, or of a proposed document, whoever asks: nothing is served, and no pack version exists, until a person accepts it and a build makes one (Git Issue #55, decided 11 Dec 2026). Uploading a language pack ZIP stays supported. **Partly built:** the API and the MCP tool are built; the web app's "new language version" flow comes with the web half of Git Issue #55. Matching letters by closest sound, adding missing items to a recording worklist (#41) and starting from an empty journey are not built (open in the issue). | API `apps` (and its `mcp/` module), `library` (`library.match.ts`); web `apps`; MCP |
| R-58 | A letter picture, or a recording of a letter's sound, a word, a syllable or a sentence, written with a token (an AI client through MCP, or REST with a bearer token) must be a draft: the letter, sound or word keeps the file the apps are served until an editor signed in with a session accepts the draft, which checks again that the asset and the file still exist and makes it the served file in one step, or discards it. An item holds at most one pending draft per picture or recording (a newer one replaces it); accepting and discarding record who did it and when. An accepted recording is the item's next version, in the name of the token's owner (R-60). A token may not remove a picture or recording the apps are served, nor delete an item that holds one. A person's upload stays live at once. Editors must see a pending draft plainly as a draft, with its file to look at or play, and accept or discard it, and must be able to find the items with a draft waiting from the library list (each listed item counts its pending drafts, and the list filters on them). UI text recordings stay live, as they never reach the apps through Publish. **Partly built:** the API is built (Git Issue #83); the web library shows drafts with Accept and Discard once the web half of Git Issue #83 merges; who accepted or discarded a draft is on the draft, not yet in the audit log (Git Issue #118). | API `library`, `phonics`; web `library`; MCP |
| R-60 | Every recording of a letter's sound, a word, a syllable or a sentence that was served must be kept as a numbered version with its own file, who uploaded it, when, and an optional note. Replacing or removing a recording, or deleting the item, must not overwrite or delete an earlier one; the recordings served when this was built are version 1, their uploader named only where the CMS knows. Staff must be able to list an item's versions, deleted items included, and play each; who uploaded one is shown to editors only. A recording is never deleted, so a language that has any cannot be deleted either, only retired. An old snapshot must lead to the recordings it pointed at, and say which of a letter's sounds had one that was replaced before recordings were kept. Each version has its own review state (R-61). UI text recordings and pictures have no versions and take no note, and making an old version the served one again is done by uploading it. **Partly built:** the API is built (Git Issue #39, roadmap F3); the web library shows the version history once the web half of Git Issue #39 merges. | API `library`, `phonics`; web `library`; MCP |
| R-61 | Every letter, sound, word, syllable and sentence, and every version of its recordings (R-60), must have a review state: not reviewed, AI checked, native reviewed or problem found; a new recording version starts at not reviewed. Editors must be able to set any state and to write a comment, which problem found requires; who set what, and when, is kept as a history that staff can read, the names shown to editors only. A token (an AI client through MCP, or REST) may set only AI checked, not over a person's native reviewed or problem found, and may comment; it must never set native reviewed. An asset whose content changed after its review, or after a recording's, keeps the state and must say so; content is what a learner sees or hears described (text, gloss, pictures, a letter's sounds, a word's segments and the pronunciation derived from its phonemes), not its tags, internal notes or recordings. A review sent for content that changed since its writer read it must be refused. The library list must show the state and filter by it, and by what changed since its review. The state is information only: it does not change what the requirement checks ask for or what Publish ships. UI text has its own approval (R-48) and no review state. **Partly built:** the API is built (Git Issue #40, roadmap F20); the web library shows and sets the states once the web half of Git Issue #40 merges. Outside reviewers (R-59) cannot set states yet. | API `library`; web `library`; MCP |
| R-62 | Anyone signed in (contributors included) must be able to try a gameplay document in its game from the app page: the action opens the app's URL in a new tab with the document's public address (R-25) as the `content` query parameter. It is disabled, with the reason, when the app would get nothing: the gameplay document has no version for the app's active schema version or its references were never resolved. It opens what the public address serves, never a draft (R-56). | web `apps`; API `apps` (`/api/public/contents/{id}`) |
| R-63 | Staff (contributors included) must be able to see, for one language, everything that still needs a recording: each letter (with its unrecorded sounds), syllable, word and sentence of its library that is not fully recorded, those a game switched on in the language needs first, with which games need each (a game needs an item only while the requirement the item fails is short of items: one already met needs no more recordings) and how many more items each game asks for, worked out from the library and the games' requirement checks (R-27) whenever it is read, and narrowed by type or by game. An editor must be able to upload a recording straight onto the item from that list, under the rules of any other upload (R-11, R-58, R-60); an item leaves the list once it is recorded, and one whose recording waits as a draft stays, marked. What a game asks for and the library does not have is counted per game, not listed. AI clients can read the same list. Reviewers do not see it. **Partly built, by decision (Git Issue #41, 2026-12-29):** the list and the upload come first (the API is built; the web page comes with the web half of the issue); "to be created" placeholders for the items a new game needs, and recording in the browser, are its second slice. | API `recording-worklist`, `library`, `language-assets`; web `worklist`; MCP |

### 6.6 Asset requirements and checks

| ID | Requirement | Delivered by |
|---|---|---|
| R-26 | An admin must be able to maintain a requirements list for each engine and each book: save numbered versions, activate one, see a change log, dry-run and import; a requirements file inside an uploaded engine or book ZIP is saved as a version waiting for an admin. An AI client with an admin's `edit` token must be able to save, activate, dry-run and import through MCP (Git Issue #113). | API `requirements`, `content-items`; web `requirements`; MCP (admin tools) |
| R-27 | Staff must be able to check one language against a game's or book's active requirements and see, per rule, how many items are needed, match, pass and are missing, and which items fail. An AI client can read the same check narrowed to what a game still needs in a language (the gaps per asset type, with the language's app entry for the game) through a read-only MCP tool. | API `requirements`; web `requirements`; MCP |
| R-28 | The CMS must work out each language's asset set (the library items that its published apps' requirements rules match, its published apps being its language manifest's games that ship, plus the letters, syllables, words and sentences that its live gameplay documents point at, whichever app those belong to; with sizes and an estimated download) and each app's check result, show it to staff, and list it in the language's published file. A manifest whose games that would ship fail their check (a missing asset, or a check that cannot run) cannot be promoted to QA (R-55). **Partly built:** a failed check does not block Publish, and devices still load language material from the language pack. | API `language-assets`, `revisions`; web `requirements` (LanguageAssetsPage); published files |

### 6.7 Language app lists

| ID | Requirement | Delivered by |
|---|---|---|
| R-29 | Each language's app list must be its language manifest (R-52, R-53): its games in order with the versions it pins, each pack showing the newest version of its part, then the games that have a language pack in the language but are not in the manifest, shown as removed with their default title; with each app's problems listed (missing engine or book pack, missing icon, pack not ready, invalid engine settings, a pinned version that is gone). A new upload goes live only once the manifest pins it. | API `language-apps`; web `languages` (Apps tab); MCP |
| R-30 | Editors must be able to hide, remove, retitle or reorder an app in one language and reset it (switched on, default title, same place); each change is a change of the language manifest (a new version, recording who made it) and of nothing else, and an app switched on that was not in it is added at the end with its default title, pinned to the newest stored version of each part. The Apps tab and the language app tools stay editable views of the language manifest (Git Issue #124); the old per-language overrides are no longer written. | API `language-apps`; web `languages`; MCP |
| R-52 | Each language must have exactly one language manifest, made with the language (and, for the languages that existed before, from their app list at the first start); editors may also keep study, pilot and other manifests of a language. A manifest records its name, purpose, language, description, a version raised by every change, and who changed it last and when. Anyone signed in reads manifests (an MCP read tool too); editors create, rename, describe and delete them; a change based on an older version is refused, naming the current version; a new manifest starts in Development and a manifest in QA cannot be changed (R-55); the language manifest cannot be deleted, nor one a group lists (R-64); a language's manifests go with it when it is deleted, out of the groups too. Publish writes each language's file from its language manifest (R-32). | API `game-manifests`; MCP |
| R-53 | A manifest must hold an ordered list of games, each with its title, on or off, and the version each part (engine, book, language pack) is pinned to. Editors add a game (pinned to the newest ready version of each part), remove, switch on or off, retitle and reorder games, and move a pin forward or back to another ready version of the same part; a new upload changes no pin. The manifest shows, for each game, the newest version of each part and whether a newer one exists, its problems (a pinned version that is gone among them) and whether it would ship, its asset check on request, and the games that could be added. A pinned version cannot be deleted. | API `game-manifests`; MCP |
| R-55 | Each manifest must be in one state: Development, QA or Production. New manifests start in Development; those that existed before states are in Production. An editor with a session promotes a manifest from Development to QA, which is refused while a game that would ship fails its asset check (R-28) or when no game would ship, and moves one in QA back to Development; neither raises its version. A manifest in QA cannot be changed. Promoting writes the manifest's file to a QA location of the content bucket, separate from the live files and configurable per environment, for QA builds of the parent app (its reading contract is still to be confirmed with the parent app team); moving back removes it. Only Publish makes a manifest Production, and only at the version it published: a manifest moved back, or changed and promoted again, while a Publish ran keeps its state. A live app must never be served a manifest in Development or QA before a Publish. A Publish ships every language manifest in QA at once, whoever promoted it. A manifest in Production stays editable and stays in Production; the change ships at the next Publish. Each promote and move back, refused and failed ones included (a bearer token's refused attempt too, Git Issue #172), is recorded in the audit log (R-54) with who did it; a Publish to Production is recorded once, as the Publish. The QA location is publicly readable today and its index lists every manifest in QA; whether that may stay so is to be confirmed with the parent app team with the rest of the QA location. **Partly built:** the web app's Manifests page has no state steps or promote action yet (Git Issue #123). | API `game-manifests`, `revisions`, `v2-publish`, `audit-log` |
| R-64 | Staff must be able to say which people get which content, by group: a named audience (a pilot, a study, a study's arm) with a code that never changes and is never used twice, and for each language at most one study, pilot or other manifest (R-52). A language a group does not list gets the normal content. Anyone on the staff reads groups; only an editor signed in with a session creates, renames, describes, closes or reopens one, or gives it a manifest or takes one away (R-05), and each change that changes something is in the audit log (R-54). A change based on an older version of the group is refused, naming the current version. A group is closed, never deleted, and a closed one takes no change until it is reopened. A manifest a group lists, open or closed, cannot be deleted. The CMS keeps no list of who is in a group: a phone will hold its group's code (R-43). **Partly built** (Git Issue #65, slice 1; george, 29 Dec 2026): **groups do not reach phones yet**, and a Publish writes the same files as before. The published files of a group, and a lock on the manifest a running study uses, are slice 2, which waits for the pilot and research leads to confirm the answers in `specs/065-group-access/spec.md`. | API `groups`, `game-manifests`, `audit-log`; web `groups` |

### 6.8 Publishing (v2, current)

| ID | Requirement | Delivered by |
|---|---|---|
| R-31 | Published files must follow the v2 format (index of languages, one file per language, per-pack manifests with size and MD5, icons), be validated against its JSON Schema before writing, and list languages alphabetically by English name ignoring case and accents. | API `v2-format`, `v2-publish`; published files |
| R-32 | An editor with a session must be able to publish: the CMS generates the files from current data (only `active` languages with at least one visible app whose language manifest is in QA or Production, never Development; each language's file from its language manifest, with the versions it pins; other manifests are not published), records which manifest and manifest version each language file came from, checks that every pack and icon they point to exists, writes the language files then the index, asks the CDN to purge, and records a numbered revision with its files, after which every manifest it wrote that is still in QA at the version it wrote is in Production (R-55); one publish runs at a time. **Partly built:** the CDN purge does nothing yet (CLT-216); files carry a 60-second cache time. | API `revisions`; web `publish` |
| R-33 | Staff must be able to preview what a publish would change against the live revision, language by language and app by app, with the problems that keep apps out and why a language would leave (deleted, not active, no visible app, or its language manifest is in Development), without writing anything. When the live revision is a rollback, the preview warns that publishing sends the manifests' current pins again and names each app whose pins differ from the live files; it never stops a Publish. An AI client can read the same, with the live revision, through a read-only MCP tool. | API `revisions`; web `publish`; MCP |
| R-34 | Staff must be able to see the live revision and the revision history, and an editor with a session must be able to roll back to an earlier published revision, or to the live revision itself once a later Publish or rollback was attempted, since that attempt may have left other files live (Git Issue #182). A rollback puts that revision's files back and removes none: a language file only the failed attempt wrote stays in the bucket, and the restored index does not list it. Each Publish and each rollback is recorded in the audit log (R-54). | API `revisions`, `audit-log`; web `publish` |

### 6.9 Old publishing model (kept, being retired)

| ID | Requirement | Delivered by |
|---|---|---|
| R-35 | Each content version must have a channel (`development` or `production`); an editor with a session can promote a version (the previous production version returns to development) and demote one (dependent versions follow, with a dry run). The web app no longer offers these actions (hidden until CLT-221). | API `content-items`; web `inventory` (hidden) |
| R-36 | Editors must be able to keep curated manifests of tiles, validated against existing content, with one protected "all-development" manifest kept in step automatically. The web app redirects `/manifests` to Languages. | API `manifests`; web `manifests` (unreachable) |
| R-37 | Staff must see a delivery status (rebuild and publish state of the CMS and PUBLIC buckets) and the report of what changed since the last publish of this model, and editors with a session can request a rebuild or a publish. **Partly built:** the API records state only and writes no files; the web app still shows the status banner on every page except Publish. | API `publishing`; web `publish` (DeliveryBanner) |

### 6.10 MCP and developer tools

| ID | Requirement | Delivered by |
|---|---|---|
| R-38 | An MCP server must expose tools for the library (UI text included, with a read of what a language still needs), languages, engines and slugs, version notes, requirement reads (with what a game still needs in a language), gameplay data (whose writes are drafts until a person accepts them, R-56, including another language's version filled from the library, R-57), language app lists, the developer spec, the publish status (the live revision and what the next Publish would change, read-only, people shown by id and role) and manifests (read-only, people shown by id and role), and admin tools for schema apps, schema versions and requirement lists, for an `edit` token whose owner is an admin (Git Issue #113); each tool calls the same service rules as REST, tools a token may not call are hidden, and calls are rate-limited and size-limited. No tool approves UI text. Where a read shows an author only to editors (library snapshots), an `edit` token whose owner has an editor role sees it, as on REST; an `upload` token, or an `edit` token owned by a contributor, does not (Git Issue #70). | API `mcp` and each feature's tool module |
| R-39 | A Claude custom connector must be able to reach the MCP server through OAuth 2.1 (discovery, client registration, authorization code with PKCE, refresh, revoke), where the staff member pastes their MCP token on the CMS's authorize page; it is off when MCP is disabled. | API `mcp-oauth` |
| R-40 | The game developer spec must be versioned Markdown in the API repo, served publicly and through MCP; a malformed spec stops start-up. It must say how an upload reaches learners (once the language's manifest pins it, R-53). It must include the parent app's reading contract for the published (v2) files, with sample files that the CMS's own publish produces from its test data and that a test keeps equal to that output; since contract 1.2 it says that each language file is made from that language's manifest and that other manifests are not published, and since 1.3 it defines the manifest states and describes the QA location (to be confirmed with the parent app team). **Partly built:** the samples are not yet published on the test environment. | API `developer-spec`; MCP |

### 6.11 Cross-cutting and operations

| ID | Requirement | Delivered by |
|---|---|---|
| R-41 | All input must be validated before use, and every REST error must use one envelope `{ error: { code, message, details? } }` with HTTP status codes (the OAuth endpoints answer in the OAuth error format or with an HTML page, and MCP transport errors in JSON-RPC); the API must match its OpenAPI contract (routes, security, roles, error codes). | API all features, `docs/openapi.yaml`; web shows the messages |
| R-42 | Writes must record who did them and when (uploads, schema and content versions, requirements versions, overrides, revisions, snapshots, user deactivation). Every write that changes something through the web app, a bearer token on REST or MCP is also an entry in the audit log (R-54, Git Issue #118). **Partly built:** the per-table fields still hold emails, not user ids (Git Issue #118's last part); a history panel per record in the web app is not built (Git Issue #118's web part). | API all writing features |
| R-43 | The CMS must hold no learner data: only content, language assets and staff accounts (emails, roles, a note per user, tokens, and sessions with the Google profile name and picture). | API, web |
| R-44 | Data must persist in PostgreSQL through committed migrations, each with a down file or a note saying it is irreversible, applied expand/contract so the previous image still works; operators can see the schema head and roll back, and can run the one-off catch-ups that bring data written by older releases up to today's rules (`register-library` for the library registry of R-10, `backfill-packs` for the packs and icons of R-18), each with a dry run first and safe to run again. One change-over runs by itself at start-up, before anything is served: each language without a language manifest gets one from its app list (R-52, Git Issue #121), and, once, at the first start of the release where Publish reads them, every language manifest nobody has edited is made again from the app list of that moment; it makes nothing on later starts, and a failure stops the start. An in-memory data source serves tests and CI. | API `drizzle/`, `src/shared/db` |
| R-45 | The API must be operable: liveness and readiness checks, per-IP rate limits, request ids, JSON logs without secrets, graceful shutdown, security headers, CORS, refusal of signed-in changes sent from another site (the `Origin` check), and a container image deployed to the test environment by CI. CI must prove on every pull request into `main` that the built server boots and answers its liveness and readiness checks. | API `health`, `src/shared/http`, `.github/` |
| R-46 | The web app must stay usable and accessible: error screens per section and for an unreachable server, keyboard use, and zero automated accessibility violations per page and role. | web `src/app`, `auth` |
| R-50 | Operators must be able to copy an environment's content (languages, the language library and its media, engines, game files with their packs and icons, the requirement lists, apps with their schemas and gameplay data, each language's app list and its manifests, and the groups with the manifests they list (R-64)) into an empty environment: an export into a bundle with checksums and row digests, read from one consistent snapshot, that leaves users, sessions, tokens, upload bookkeeping, publish history and old-model data behind and can leave named languages behind; a load that is a dry run unless asked to apply, refuses a damaged bundle, the wrong or source deployment, stores not meant for the target, another schema head, or a target that already holds content, writes the files before the rows, and points the gameplay documents' resolved media URLs at the target's API; and a verify report of the target against the bundle that compares row contents, not only counts. A runbook covers the move from test to prod, its undo and a commit whose outcome is unknown. **Not yet cleared to run against production:** the review findings listed at the top of `docs/content-copy.md` and the runbook are fixed (Git Issue #105) but stay listed until a trial and that review accept the fixes. | API `src/shared/db/copy`, `docs/content-copy.md`, `docs/prod-cutover-runbook.md` |
| R-54 | Every Publish and every rollback must add one entry to an append-only audit log, whatever its outcome: who (the signed-in person's user id and email), when, the revision it recorded, the revision a rollback put back, the languages it sent with the manifest and manifest version of each, and whether it succeeded, failed or was refused, with the reason. A bearer (MCP) token that tries to publish or roll back is refused, and that refusal is an entry too (outcome refused, naming the token's owner, never the token); other refusals before the action begins (a missing role, a bad body) are not. No entry is ever changed or deleted. Writing the entry is best effort and must neither change the action's answer nor leave the action half done: it is tried three times, with a short wait between tries, and when all fail the whole entry goes to the server's error log. An entry can still be missing from the log (the server dies between the revision being recorded and the entry written, or every try fails and only the error log holds it); the revision row keeps who, when and the outcome. Admins must be able to read the log, with a signed-in session only (never an MCP bearer token), a page at a time, newest first, narrowed by kind and time range. Each promote and each move back (demote) of a manifest (R-55), whatever its outcome, is an entry too, with the manifest's language and version; a bearer token refused on them is recorded as one refused on Publish is, unless the manifest does not exist (Git Issue #172). Every other write that changes something (Git Issue #118), through the web app (a signed-in session), a bearer token on REST, or an MCP tool, is one `change` entry, written before its answer by the same best-effort rule (each try limited to a few seconds, so a stuck log delays an answer by seconds at most): who (the person, or the token's owner), which token by its id (never the token itself), when, how (session, bearer or MCP), the operation (the route as the API contract names it, or the tool), the request path, the ids of the records it touched, and the status; never what was sent, and never another person's email (a change to a person names them by their user id). A change that gives a person a role or review languages, or takes them away (adding them, adding them back after a removal, changing either, or removing them), also holds the role and the review languages they had and have (nothing before for someone added, nothing after for someone removed), taken from what is stored; the two sides show whether the role, the languages or both changed (Git Issue #178). Deleting a language takes it from its reviewers; that one entry names the language and those reviewers by user id, and the groups that lose its manifest (R-64), so it is in the history of each. The person's note is never in it. A change that altered neither, and every other entry, says that no access changed. One request is one entry. Writes that store nothing (checks, dry runs, previews of an import, a group change that changes nothing) and refused, invalid or failed requests are not entries, nor are signing in and out and the MCP connector's OAuth calls; a test fails when a new write is neither recorded nor listed with its reason. Admins can also narrow the log to one record (its history), to one person and to one kind of record, which each entry names (Git Issue #171), and read it on a page of the web app that only admins see. **Partly built:** no history panel per record (Git Issue #118's web part); who may see and export the wider log and how long entries are kept are open (Git Issue #118 keeps admins only, with a session, and keeps every entry). | API `audit-log`, `revisions`; every REST mount that changes content; MCP |

### 6.12 Home

| ID | Requirement | Delivered by |
|---|---|---|
| R-51 | Anyone signed in must be able to see, in one read, what needs attention: languages counted by status; library items missing audio and UI text not yet approved; the apps switched on in an Active language that cannot be published, with their problems; the visible apps whose library check is short or could not run; the languages with missing or out-of-date UI text; the live revision with who published it (their email) and when, a running publish, and what a Publish now would change; and, for each language in setup or active, its library items and those missing audio, its UI text counts, its apps published (in the live revision) out of its apps, and its library checks by status. It writes nothing; every fix happens on the page that owns it. **Partly built:** the API's summary exists (Git Issue #111); the Home page in the web app is still to come. The "manifest failing its cross-check" row waits for #116. | API `home` |

## 7. Measures of success

The repos state no product KPIs (usage, publish frequency or similar). What they do state are engineering gates:

- API: `npm run typecheck`, `npm run lint`, `npm run test:coverage` with an 80% coverage threshold, and
  `npm run test:db` on Postgres, before every commit (`CLAUDE.md`); four CI checks on pull requests into `main` or
  `develop`, which must be green before a merge into either branch (constitution); GitHub enforces this on neither
  branch today (DEVSPEC section 34.1).
- API: the contract test fails when mounted routes, security or roles differ from `docs/openapi.yaml`.
- Web: `src/app/a11y.spec.tsx` must find zero axe violations; theme colors must meet WCAG AA contrast
  (`README.md`). No coverage threshold is set in the web repo.

## 8. Constraints

- Stack: API on Node 22, TypeScript strict, Express 5, Zod 4, Drizzle on PostgreSQL 16; web on React 19, Vite, React
  Router 7, MUI (`.specify/memory/constitution.md`, web `README.md`).
- Environment: one test environment (GCP project `cl-cms-test`, a single Compute Engine VM with Docker Compose, uploads
  in a private bucket, published files in a public content bucket). Dev and prod pipelines are placeholders.
- Two stores: private uploads (ZIPs, icons, recordings) and the public content store (published files, packs,
  icons). Content-store writes are create-only for packs and icons.
- Limits: 100 kB JSON bodies (5 MB under `/api/apps`, 8 MB for MCP); 200 MB ZIP, 2 MB icon, 5 MB library media file;
  packs up to 2000 files and 300 MiB by default.
- Game packs are uploaded through REST only, never as MCP tools.
- Feature-driven layout with an architecture test; Gherkin scenarios first; one commit per task.
- Lists sort the same on every machine: text order is the root collation (case and accents distinct), never the
  server's locale.

## 9. Risks

- **Two publish models.** The old model (channels, manifests, delivery status) still runs next to v2, and some wording
  and counts (for example languages' games "in production") still use old-model terms. Removal is tracked as CLT-221.
- **No CDN purge yet.** App users may see files up to 60 seconds old after Publish or rollback (CLT-216).
- **Asset checks do not gate Publish.** A language can be published with apps that fail their requirements.
- **No production environment.** Behaviour under production load and data is untested.
- **Shared AI traffic.** Claude's calls come from shared addresses, so MCP and OAuth limits are per owner or per
  bucket rather than per IP; a misconfigured limit can throttle every member.
- **Library upsert and database pool.** Start-up refuses a pool too small for the upsert concurrency and warns when
  headroom is one connection (`specs/042-library-upsert-hardening`).
- **UI text reaches phones only through an app release.** The CMS gives a language's file for the parent app; a
  developer adds it to the app, and app users see it after the next release (`specs/043-ui-text`).
- **The API and the web app must be deployed together for UI text.** A web app older than `specs/043-ui-text`
  refuses library snapshots that hold UI text.

## 10. Traceability

| R-id | API feature folder(s) | Web feature folder(s) |
|---|---|---|
| R-01 | `session`, `users` | `auth` |
| R-02 | all (`src/shared/auth`) | `auth` |
| R-03 | `users` | `users` |
| R-04 | `mcp-tokens` | `tokens` |
| R-05 | `users`, `mcp-tokens`, `revisions`, `publishing`, `content-items`, `library`, `apps` | none |
| R-06 | `languages` | `languages` |
| R-07 | `languages` | `languages`, `current-language` |
| R-08 | `languages` (`src/workflows`) | `languages` |
| R-09 | `languages`; `library` (`countRecordings`) | `languages` |
| R-10 | `phonics`, `library` | `library`, `graphemes`, `words` |
| R-11 | `phonics`, `library` | `library`, `graphemes`, `words` |
| R-12 | `phonics`, `library` | `library` |
| R-13 | `library` | `library`, `current-language` |
| R-14 | `library` | `library` |
| R-15 | `library`, `mcp` | none |
| R-16 | `engines` | `upload` |
| R-17 | `engines` | `inventory` |
| R-18 | `content-items` | `upload` |
| R-19 | `content-items` | `inventory` |
| R-20 | `previews`, `content-items` | `preview`, `inventory` |
| R-21 | `activity-library` | none |
| R-22 | `apps`, `engines` | `apps` |
| R-23 | `apps`, `content-items` | `apps` |
| R-24 | `apps`, `phonics`, `library` | `apps` |
| R-25 | `apps` | none |
| R-26 | `requirements`, `content-items` | `requirements` |
| R-27 | `requirements` | `requirements` |
| R-28 | `language-assets`, `revisions` | `requirements` |
| R-29 | `language-apps` | `languages` |
| R-30 | `language-apps` | `languages` |
| R-31 | `v2-format`, `v2-publish` | none |
| R-32 | `revisions`, `v2-publish` | `publish` |
| R-33 | `revisions` (and its `mcp/` module) | `publish` |
| R-34 | `revisions`, `audit-log` | `publish` |
| R-35 | `content-items` | `inventory` (hidden) |
| R-36 | `manifests` | `manifests` (unreachable) |
| R-37 | `publishing` | `publish` |
| R-38 | `mcp` and feature `mcp/` modules | `tokens` |
| R-39 | `mcp-oauth` | none |
| R-40 | `developer-spec` | none |
| R-41 | all (`src/shared/http`) | all (`src/shared/api`) |
| R-42 | all writing features, `audit-log` (`recordChanges` on the REST mounts, `toolChangeRecorder` on the MCP registry) | none yet (Git Issue #118's web part) |
| R-43 | all | all |
| R-44 | `src/shared/db` (with `register-library` and `backfill-packs`), `drizzle/` | none |
| R-45 | `health`, `src/shared/http`, `scripts/ci/` | none |
| R-46 | none | `src/app`, `auth` |
| R-47 | `library` | `ui-text` |
| R-48 | `library` | `ui-text` |
| R-49 | `library` | `ui-text` |
| R-50 | `src/shared/db` (`copy/`, `copy-commands.ts`) | none |
| R-51 | `home` | none yet (the Home page, Git Issue #111) |
| R-52 | `game-manifests` (and its `mcp/` module), `languages`, `revisions` | none yet (Git Issue #123) |
| R-53 | `game-manifests`, `language-apps` (`assemblePublishedApps`), `content-items` | none yet (Git Issue #123) |
| R-54 | `audit-log`, `revisions`, `game-manifests` (`onStateChange`, wired in `buildCms`), `mcp` (`onWrite`), `users` (a change of role or review languages); `src/app.ts` (`recordsChanges`) | `audit-log` (Git Issue #171); the history panel per record: none yet (Git Issue #118) |
| R-55 | `game-manifests` (`game-manifests.qa.ts`), `revisions` (`onPublished`), `v2-publish` (`isPublishableLanguage`) | none yet (Git Issue #123) |
| R-56 | `apps` (and its `mcp/` module) | `apps` (the web half of Git Issue #120) |
| R-57 | `apps` (and its `mcp/` module), `library` | `apps` (the web half of Git Issue #55) |
| R-58 | `library` (`library.media-drafts.*`), `phonics` (`phonics.media.ts`) and their `mcp/` modules | `library` (the web half of Git Issue #83) |
| R-59 | `review`, `users`, `mcp-tokens`, `mcp` (`mayCall`); `src/shared/auth` (`requireStaff`), `src/app.ts` (`Mount.reviewers`), `src/config/env.ts` (`REVIEWERS_ENABLED`) | `review`, `users`, `auth` |
| R-60 | `library` (`library.audio-versions.*`), `phonics` (`phonics.media.ts`) and their `mcp/` modules | `library` (the web half of Git Issue #39) |
| R-61 | `library` (`library.reviews.*`, the `review` of `library.read.service.ts` and `library.audio-versions.service.ts`) and its `mcp/` module | `library` (the web half of Git Issue #40) |
| R-62 | `apps` (the public read, R-25) | `apps` (`ContentsTable`, "Launch") |
| R-63 | `recording-worklist` (and its `mcp/` module), `library` (`toRecord`), `language-assets` (`checkMany`) | `worklist` (the web half of Git Issue #41) |
| R-64 | `groups`; `game-manifests` (a listed manifest is not deleted), `languages` (a deleted language leaves the groups), `audit-log` (the record kind `group`), `src/shared/db/copy` | `groups` (S41) |

## 11. Change log

- 2026-12-07 — george dzavashvili — First draft, describing the code on `main` at `934e6fe` (API) and `4614e2f` (web).
- 2026-12-10 — Bernhard Cena — UI text in the language library (Git Issue #43): new R-47 to R-49; R-05, R-09, R-13,
  R-14, R-15 and R-38 cover UI text.
- 2026-12-11 — George Dzavashvili — Tokens can't change app-facing content without Publish (Git Issue #83): R-05 adds rebuild requests, version delete, superseded removal and preview creation, and records the open decision on live public URLs; R-19, R-20 and R-37 need a session for those writes.
- 2026-12-11 — George Dzavashvili — MCP publish status (issue #85): R-33 and R-38 name the read-only tool for the live
  revision and the next Publish's changes.
- 2026-12-11 — George Dzavashvili — Git Issue #74: R-37 names the change report, R-44 the operator catch-ups `register-library` and `backfill-packs`, and R-45 the CI boot check of the built server; no new id.
- 2026-12-11 — George Dzavashvili — R-40 covers the parent app reading contract for the v2 files and its tested sample files (GitHub issue #87).
- 2026-12-11 — George Dzavashvili — Security and consistency fixes (Git Issue #68): R-45 adds the `Origin` check on signed-in changes; §8 says lists sort with the root collation, never the server's locale.
- 2026-12-11 — George Dzavashvili — Content copy between environments (Git Issue #84): new R-50 in 6.11 and its
  traceability row.
- 2026-12-11 — George Dzavashvili — Session and token expiry (Git Issue #70): R-01 ends a sign-in 14 days after its last use; R-04 ends a token 90 days after creation, makes its hash unique and says what `upload` allows; R-38 shows a snapshot's author by token permission.
- 2026-12-11 — George Dzavashvili — MCP game gaps (issue #86): R-27 and R-38 name the read-only tool for what a game
  still needs in a language.
- 2026-12-11 — Bernhard Cena — Requirements rules (Git Issue #72): R-28 says how the asset set is filled, as the
  code does it: its published apps' rules, plus the letters and words its live gameplay documents point at. No new id.
- 2026-12-14 — George Dzavashvili — Review fixes for the work merged on 11 December: R-05 records uploads and rebuild requests as open token-write decisions (Git Issue #83); R-38 shows a snapshot's author to an editor's `edit` token only (Git Issue #70); R-50 gives the real reason the requirement lists stay behind and says the copy is not yet cleared for production (Git Issue #84); the engineering gates say the four CI checks must be green but GitHub enforces none.
- 2026-12-14 — George Dzavashvili — Content copy review fixes (Git Issue #105): R-50 moves the requirement lists, reads the export from one snapshot, ties the load to the target's stores, points resolved media URLs at the target's API, writes files before rows, compares row contents in the verify, and adds the undo and unknown-commit steps to the runbook; the copy stays not cleared for production until a trial and the review accept the fixes.
- 2026-12-14 — Bernhard Cena — Small API inconsistencies (Git Issue #73): version line only. No requirement changes:
  the fixes are details below R-01, R-07, R-10, R-23 and R-44, described in the DEVSPEC.
- 2026-12-15 — George Dzavashvili — MCP tool count (Git Issue #113): the MCP server row of section 2 counts 56 tools in `docs/mcp-tools.md`, as the app registers, instead of 54.
- 2026-12-16 — Bernhard Cena — Error codes in the contract (Git Issue #110): R-41 names the error codes among what the
  API must match in its OpenAPI contract (the contract test checks them since #110); the trace targets cite DEVSPEC
  v0.22 and TESTSPEC v0.24. No requirement id changes.
- 2026-12-16 — Bernhard Cena — Merge of `develop` (`f0b09a8`, the MCP tool count of Git Issue #113) into the error
  codes branch (Git Issue #110): both sides' changes kept (section 2's 56 tools, R-41's error codes); v0.16, one above
  both sides' v0.15; the trace targets cite DEVSPEC v0.23 and TESTSPEC v0.25.
- 2026-12-16 — George Dzavashvili — Home page summary (Git Issue #111): new R-51 in a new section 6.12 and its traceability row; apps published are the apps in the live revision, and the publisher is shown by email.
- 2026-12-16 — George Dzavashvili — Merge of `develop` (Git Issue #110, error codes in the contract) into the Home page summary branch (Git Issue #111): both sides' changes kept (R-41's error codes; R-51 and section 6.12); v0.17, one above both sides' v0.16; the trace targets cite DEVSPEC v0.24 and TESTSPEC v0.26.
- 2026-12-16 — George Dzavashvili — Users list with deactivated users (Git Issue #117): R-03 extended so an admin sees every user, active or deactivated, with each one's status and removal time, and partly built until the web Users page shows deactivated users.
- 2026-12-16 — George Dzavashvili — MCP admin tools (Git Issue #113): R-04 lets an admin's `edit` token, read at each call, call the new admin tools; R-22, R-23, R-26 and R-38 add those tools for schema apps, schema versions and requirement lists; R-05 records that a schema activation through MCP reaches the apps at once (open decision with #83); the AI assistant role and section 2 count 67 tools.
- 2026-12-17 — George Dzavashvili — Manifests in the API, pull request 1 (Git Issue #121): new R-52 (the manifest record) and R-53 (its games list with pinned versions), both partly built until Publish reads them, with their traceability rows; R-44 gains the start-up change-over and R-38 the manifest read tools (69 tools in section 5 after merging `develop` with #113's 67); v0.20, one above `develop`'s v0.19 (#129).
- 2026-12-17 — George Dzavashvili — Syllable and sentence references (Git Issue #114): R-11 serves syllable and sentence recordings at public URLs for games, R-24 lists the five reference kinds and is partly built until the web app offers the new ones, and R-28's asset set includes the syllables and sentences live documents point at; v0.21 (v0.20 is taken by the work of #121).
- 2026-12-17 — George Dzavashvili — Merge of `develop` (`2517861`, Git Issue #121 part 1, pull request #130) into the syllable and sentence references branch (Git Issue #114): both sides' changes kept (R-52, R-53, R-44, R-38 and 69 tools of #121; R-11, R-24 and R-28 of #114); stays v0.21, above `develop`'s v0.20; the trace targets cite DEVSPEC v0.29 and TESTSPEC v0.31.
- 2026-12-17 — George Dzavashvili — Merge of `develop` (`a779eb5`, Git Issue #131, Postgres tests in four shards, pull request #135) into the syllable and sentence references branch (Git Issue #114): no requirement changes (#131 changes CI only); stays v0.21, above `develop`'s v0.20; the trace targets cite DEVSPEC v0.33 and TESTSPEC v0.35, where this branch's changes now land because `develop` moved past v0.29 and v0.31.
- 2026-12-17 — George Dzavashvili — Manifests in the API, pull request 2 (Git Issue #121): Publish, the preview and every app list read the language manifests, so R-29 (pinned versions ship, a new upload only once pinned), R-30 (Apps tab edits change the language manifest), R-32 (each file from its language manifest, recorded on the revision), R-33 (the rollback warning), R-28 (the asset set follows the language manifest), R-19 (pinned versions are never deleted or superseded), R-44 (the one-time refresh of untouched manifests) and R-50 (the copy moves the manifests) change; R-52 and R-53 are no longer partly built.
- 2026-12-17 — George Dzavashvili — Merge of `develop` (`63df276`, Git Issue #114, pull request #134) into Manifests in the API part 2 (Git Issue #121): both sides kept (R-11, R-24 and R-28's syllables and sentences with #121's R-28 wording); v0.22 stays above `develop`'s v0.21.
- 2026-12-18 — George Dzavashvili — Manifests in the API, pull request 3 (Git Issue #121): R-40 says the game developer spec explains how an upload reaches learners through the language manifest's pins, and that the parent app contract (1.2) makes each language file from that language's manifest; v0.23.
- 2026-12-19 — George Dzavashvili — Audit log for Publish and rollback (Git Issue #63): R-54 added, an append-only audit log of every Publish and rollback with who, when, what went out and the outcome, read by admins with a signed-in session only, written best effort with the error log as the fallback; a bearer token refused on publish or rollback is an entry too (refused); R-34 and R-42 point at it.
- 2026-12-21 — George Dzavashvili — Manifest states (Git Issue #122): new R-55 (Development, QA and Production; promote to QA, refused while a game that would ship fails its check, and move back, both session-only; a manifest in QA cannot be changed; the QA location; only Publish reaches Production, and only at the version it published; a Publish ships every language manifest in QA; a manifest in Production stays editable; refused and failed moves are reported with who did it; the QA location's public visibility is to be confirmed) with its traceability row; R-28 blocks the promote on a failing check, R-32 publishes only language manifests in QA or Production and moves those still in QA at the version written to Production, R-33 gains the drop reason, R-52 starts new manifests in Development, R-05 adds the manifest promote and move back, and R-40 names contract 1.3.
- 2026-12-21 — George Dzavashvili — Manifest states with the audit log (Git Issue #122 after #63): R-55's promotes and moves back, refused and failed ones included, are recorded in the audit log, a Publish to Production only as the Publish; R-54 gains promote and demote entries (a bearer token refused on them not yet), R-42 names them and R-54's traceability row adds `game-manifests`.
- 2026-12-21 — George Dzavashvili — The Apps tab and the language app tools stay editable views of the language manifest (Git Issue #124): R-30 changes only the manifest, no longer the old per-language overrides, and an app added back takes its default title; R-29 shows the games not in the manifest with their default title.
- 2026-12-22 — George Dzavashvili — Schema from an uploaded game (Git Issue #119): R-23 keeps a schema file inside an uploaded engine ZIP as a proposal for the linked schema app, read strictly, which only an admin saves or dismisses and no upload saves as a version, and R-18 says the engine upload's answer reports what became of it.
- 2026-12-22 — George Dzavashvili — AI pre-fill lands as a draft (Git Issue #120): new R-56 (a gameplay document version written with a token is a draft, never live or served and never made live by adoption, until an editor signed in with a session accepts it, checked again, or discards it; one pending draft per schema version; a token's new document is a proposed document, not a document of the app until its draft is accepted; a token may rename but not move to another language or delete any document but a proposed one; drafts stored apart from the versions so a rolled-back image cannot serve one; partly built until the web half merges, with the audit log and schema activation by a token still open); R-05 makes accept and discard session-only and closes gameplay documents as a token path; R-24, R-25 and R-38 say a token's writes are drafts and the public URL never serves one; the traceability table adds R-56 and `apps` to R-05.
- 2026-12-22 — George Dzavashvili — Create a language version from the library (Git Issue #55, `specs/055-language-version-from-library`): new R-57 (an editor creates another language's version of a gameplay document, each library reference filled with the target item of the same library key or the caller's choice, every reference it cannot fill listed and counted per asset type with nothing stored, otherwise stored only as a pending draft whoever asks; partly built until the web half merges, with closest-sound matching, the worklist and an empty journey left open); R-24 and R-38 name it, and R-56 says a generated language version is a draft whoever asks; the traceability table adds R-57.
- 2026-12-22 — George Dzavashvili — The review of Git Issue #55: R-57 says a key with a collision suffix on either side, or a slug several target items share, is filled only by the caller's choice, and that every answer lists each pairing with both texts and names the target's draft waiting for review, which storing replaces.
- 2026-12-23 — George Dzavashvili — Audit log of every change (Git Issue #118): R-54 adds a `change` entry for every write that stores something through the web app, a bearer token on REST or MCP (who, when, how, the operation, the path, the records touched and the status, never what was sent; checks, refused and failed requests, sign-in and OAuth are not entries; a test fails when a new write is neither recorded nor listed) and the filter by record; R-42 says every write is now also an audit entry, with the `*_by` fields' move to user ids and the history panel still open; R-56's accept, discard and draft writes are entries; the traceability rows of R-42 and R-54 name the two seams. After review, R-54's change entries also name the token by its id, keep a changed person's user id rather than their email, are one per request, and limit each try to a few seconds.
- 2026-12-23 — George Dzavashvili — Tokens can't change app-facing content without a person, the rest of Git Issue #83 (`specs/161-tokens-and-publish-rest`): R-05 is built except the old-model rebuild a token's edit still schedules (left for Git Issue #45), and names the media draft accept and discard and schema activation as session-only; new R-58 (a token's letter picture or recording is a draft an editor accepts or discards, and a token never removes a served one) with its traceability row; R-18, R-04 and the roles table refuse the upload to a contributor signed in to the CMS while editors, admins and every `upload` token keep uploading, with the extraction at upload accepted by the product owner; R-23 and R-56 say a token cannot activate a schema version or save an app's first one; section 2 counts 69 tools; R-58 also asks that the library list show and filter the items with a draft waiting.
- 2026-12-28 — George Dzavashvili — Trying a gameplay document in its game (Git Issue #173): new R-62 (anyone signed in opens a document in its app's game from the app page, disabled with a reason when the app would get nothing) with its traceability row.
- 2026-12-28 — George Dzavashvili — Git Issue #173: R-19 says the superseded clean-up is REST only by decision (#78, 2026-12-28).
- 2026-12-28 — George Dzavashvili — Git Issue #173: R-14 says listing and reading snapshots has no web screen until after cutover, by decision (#78, 2026-12-28).
- 2026-12-28 — George Dzavashvili — A token's refused promote and move back (Git Issue #172): R-54 and R-55 say a bearer token refused on promoting a manifest or moving it back is an audit entry, as one refused on Publish or rollback is.
- 2026-12-28 — George Dzavashvili — Audit log screen (Git Issue #171): R-54 lets admins narrow the log by person and by kind of record and read it on a page of the web app; its traceability row names the web feature, with the history panel per record still open.
- 2026-12-28 — George Dzavashvili — Reviewer roles (Git Issue #61, F18): new R-59 for the outside reviewer's limited sign-in, the two roles in section 3, and R-02 and R-04 say where reviewers stand.
- 2026-12-28 — George Dzavashvili — Reviewer roles, after the reviews (Git Issue #61): R-59 says a game reviewer reads published games only, that `REVIEWERS_ENABLED` is off by default and why, and that tokens and deleted languages do not come back; its rows name the web features `review`, `users` and `auth`.
- 2026-12-28 — George Dzavashvili — Reviewer roles, after the second security review (Git Issue #61): R-59 says published games are those of the live revision, and R-03 that an admin is always left.
- 2026-12-29 — George Dzavashvili — Audio as a managed asset (Git Issue #39, roadmap F3, `specs/162-audio-managed-asset`): new R-60 (every recording that was served is kept as a numbered version, and an old snapshot leads to its recordings) with its traceability row; R-09 refuses to delete a language that has recordings; R-11 keeps a replaced or removed recording, R-14 plays a snapshot's recordings, and R-58's accepted recording is the next version.
- 2026-12-29 — George Dzavashvili — Audit log of role and language changes (Git Issue #178): R-54 says a change of a person's role or review languages, their being added, added back or removed included, holds the role and languages they had and have, from what is stored, and never their note, and that a language's delete names the reviewers it was taken from; its traceability row names `users`.
- 2026-12-30 — George Dzavashvili — Review status of assets and recordings (Git Issue #40, roadmap F20, `specs/174-asset-review-status`): new R-61 (four states, their history, what a token may set, what counts as changed since a review, information only) with its traceability row; R-13 filters the library by review state, R-60 points to R-61, and section 5 counts 71 MCP tools.
- 2026-12-30 — George Dzavashvili — Rolling back to the live revision after a later attempt (Git Issue #182): R-34 lets an editor put the live revision's files back once a later Publish or rollback was attempted, and says that a rollback removes no file.
- 2026-12-30 — George Dzavashvili — The recording worklist (Git Issue #41, roadmap F5, `specs/173-recording-worklist`): new R-63 (what a language still needs recorded, for which games, with upload onto the item; placeholders and recording in the browser are the second slice) with its traceability row; section 5 counts 72 MCP tools.
- 2026-12-30 — George Dzavashvili — R-63 after the review (Git Issue #41): a game needs an item recorded only while the requirement it fails is short of items, and the list says how many more items each game asks for.
