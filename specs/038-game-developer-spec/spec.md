# Feature Specification: Game developer spec, served publicly and through MCP

**Feature Branch**: `feature/038-game-developer-spec` (from `origin/main` at `7e04829`)

**Created**: 2026-12-02

**Status**: Draft

**Jira**: [CLT-131](https://curiouslearning.atlassian.net/browse/CLT-131) ("[CMS] F27 · Game developer spec served via
MCP"). Roadmap: **Stage 1, feature F27** (kept current at every later stage).

**Input**: CLT-131's description, Miguel's comments of 2026-11-17 (Manifest v2 facts to add, serve the asset
requirements reference) and 2026-11-20 (MCP core is done; reference `asset-requirements.json`), and the stakeholder
answers in the CMS open-questions doc, which settle the ticket's three open questions and **simplify its scope**:

- Engineers own the spec. It is a tech spec for building games that work with the CMS and the parent app.
- Source of truth: versioned Markdown in this repository (today it lives in the private parent-app repository
  `Curious-Learning-Deploy`: `docs/standalone-game-spec.md`, `docs/standalone-game-spec-data.md`,
  `docs/third-party-game-spec.md` v1.11).
- Public: "It can be public. Maybe it is just a public web page and the MCP just points to it."

So the ticket's mock-up ("Edit draft", "Publish v2.0", draft vs served versions in the database, an admin page) is
**not built**: the Markdown in the repository is the draft, a merged commit is the served version, and git history is
the version history.

## Overview

A team (or its AI agent) that builds a game for Curious Learning needs one document that says how to build, package,
test, upload and deliver it for the new CMS and the Curious Reader parent app. Today that knowledge is split across
three documents in a private repository, written for the old CMS (channels, promote, `upload_core_game`), and an AI
connected to the CMS's MCP server cannot read any of it.

This feature moves the spec into this repository as Markdown, rewrites it for AI readers with a short orientation for
people new to Curious Learning, updates it for the Stage 1 changes (Manifest v2 language files and packs, language
apps, language-asset sets, game asset requirements), serves it at a public URL anyone can read without signing in, and
adds an MCP tool that returns it (and its public URL) to a connected AI client.

## Scope

In this repository:

- `docs/game-developer-spec/`: the spec documents (Markdown, versioned in each file's header).
- A small feature that loads those documents at start-up and serves them: a public REST read (an index and each
  document) and one MCP read tool.
- `src/app.ts`: the public mount and the tool registration (additive).
- `docs/openapi.yaml`, `docs/mcp-tools.md`: the new operations and the tool's catalogue entry (additive).
- `Dockerfile`: the production image carries the documents.
- The definition of done: a game-affecting feature updates the spec (recorded in the spec itself and in this repo's
  docs, not in `CLAUDE.md` or the constitution, which this ticket doesn't change).

Out of scope: an editing UI, drafts and publishing in the database, the React page (the Advanced section, CLT-148),
an HTML rendering of the Markdown, a start-at-level launch parameter (open question, CLT-137), custom game editors
(F28, Stage 2), and any change to the parent-app repository.

## Ticket requirements mapping

| CLT-131 | Where |
|---|---|
| AC1 "Spec stored and versioned in the CMS (draft vs served)" | Simplified by the stakeholder answers: versioned Markdown in this repo (FR-001, FR-002); a merged commit is what is served |
| AC2 "Exposed as an MCP resource (`cms://spec/game-developer`)" | An MCP read tool that returns the document and its public URL (FR-008 to FR-010); see Clarifications |
| AC3 "Rewrite v1.11 for AI readers + human orientation section" | FR-003, FR-004 |
| AC4 "Stage 1 updates: language library, asset requirements (F25/F26)" | FR-005, FR-006 |
| AC5 "Definition of done for game-affecting features includes spec update" | FR-013 |
| Comment 2026-11-17: v2 facts (packs at `static/packs/<id>/`, newest upload goes live on next Publish, app id `ftm::spanish`, games read contents and phonics media only from the lang pack) | FR-005 |
| Comment 2026-11-17: also serve the asset requirements reference | FR-006 |
| Comment 2026-11-20: reference `asset-requirements.json` in engine/core ZIPs | FR-006 |
| Open questions (owner, storage, public?) | Answered by the stakeholders: engineers; Markdown in the repo; public |

## Clarifications

### Session 2026-12-02

Settled from the stakeholder answers and the ticket's comments; no question was left for a person.

- Q: Who owns the spec text? → A: Engineers (stakeholder answer). It changes in pull requests like code.
- Q: Database or Markdown? → A: Versioned Markdown in this repository (stakeholder answer). No tables, no migration,
  no draft/publish flow: the merged Markdown is the served version, git history is the history.
- Q: Public or token-only? → A: Public (stakeholder answer): no session or token for the REST read. The MCP tool
  needs a token only because every `/api/mcp` call does.
- Q: MCP resource (`cms://spec/game-developer`, as the mock-up says) or tool? → A: A read tool. The CMS's MCP server
  speaks tools only, every supported client calls tools, and the stakeholders said the MCP may "just point to" the
  public page. The tool returns the text and the public URL. A resource can be added later on top of the same
  documents (recorded as a follow-up, not built).
- Q: Rendered HTML page? → A: No: Markdown served as UTF-8 text reads in a browser and is what AI tools want. A
  rendered page belongs to the web app's Advanced section (CLT-148).
- Q: One document or several? → A: Two served documents: the main spec (with the data-reporting contract as one of its
  sections, as v1.11 did) and the asset requirements reference (Miguel's 2026-11-17 comment).
- Q: Launch parameter to start at a level? → A: Not added; it is an open question (CLT-137).
- Q: Facts that can't be checked here (the parent app's behaviour, the old pipeline's limits)? → A: Kept from the
  parent-app documents where they describe the parent app; marked "to confirm" where they describe delivery or
  anything this CMS now owns and the code doesn't show.

## User Scenarios & Testing *(mandatory)*

### User Story 1 - An AI agent reads the spec through the CMS's MCP server (Priority: P1)

An external team's AI coding agent, connected to the CMS's MCP server with a personal MCP token, is asked to build a
new game. Before it writes code it asks the server for the game developer spec and gets the whole document, its
version and the public URL it can cite to the people it works with.

**Why this priority**: it is the point of F27: an AI reads how to build, package, test and upload a game before it
starts.

**Independent Test**: call the tool with any token and compare the answer with the Markdown file in the repository.

**Acceptance Scenarios**:

1. **Given** any MCP token (upload or edit), **When** the agent lists tools, **Then** the developer spec tool is
   listed as read-only.
2. **Given** any MCP token, **When** the agent calls the tool without arguments, **Then** it gets the main spec's
   id, title, version, last-updated date, public URL (absolute) and its full Markdown text, plus the list of the other
   documents it can ask for.
3. **Given** any MCP token, **When** the agent asks for the asset requirements reference by its id, **Then** it gets
   that document the same way.
4. **Given** an id that names no document, **When** the agent calls the tool, **Then** it gets `NOT_FOUND`, and the
   message names the ids that exist.

---

### User Story 2 - A person or an AI without a token reads the spec on the web (Priority: P1)

A developer at a partner studio, who has no CMS account, opens a link to the spec and reads it in the browser; an AI
tool fetches the same URL.

**Why this priority**: the stakeholders want the spec public, so teams can read it before they have any access.

**Independent Test**: request the public URLs without any credential.

**Acceptance Scenarios**:

1. **Given** no session and no token, **When** someone requests the spec index, **Then** they get the list of
   documents with each one's id, title, version, last-updated date, size and public URL.
2. **Given** no credential, **When** someone requests a document by id, **Then** they get its Markdown text as
   Markdown, readable in a browser, the same text the MCP tool returns.
3. **Given** an unknown document id, **Then** the answer is "not found"; **given** a malformed id, the answer is a
   validation error. Neither leaks anything about the server.
4. **Given** a repeated request for an unchanged document, **Then** the client can revalidate it cheaply (the
   response carries a validator, and an unchanged document answers "not modified").

---

### User Story 3 - The spec tells a game team what is true for the new CMS (Priority: P1)

A game team reads the spec and can build, package, test, upload and get a game delivered without access to the CMS or
parent-app source code, and without being misled by the old CMS's workflow.

**Why this priority**: a spec that is reachable but wrong is worse than none.

**Independent Test**: review the text against the code (the reviewer checks each workflow statement against the
routes, tools and limits in this repository) and against the parent-app documents it replaces.

**Acceptance Scenarios**:

1. **Given** the spec, **Then** it opens with a short human orientation (who Curious Learning is, what the parent app
   is, what a game team delivers, who to contact, how to read the rest), and the rest is written for AI readers:
   numbered sections, MUST / MUST NOT rules, exact names, a summary checklist.
2. **Given** the spec, **Then** its upload and delivery sections describe this CMS (Manifest v2): slug reservation,
   the REST upload with an MCP token, the newest upload going live on the next staff Publish (no promote step),
   language apps and their ids, packs and where they are extracted, and that games read app contents and phonics media
   from the lang pack only.
3. **Given** the spec, **Then** it describes the game asset requirements file and how a language is checked against
   it, and the language-asset sets a published language file lists.
4. **Given** any statement the authors could not verify from this repository's code or the parent-app documents,
   **Then** it is marked "to confirm" rather than stated as fact.

---

### User Story 4 - Engineers keep the spec current (Priority: P2)

An engineer finishing a feature that changes how games are built, packaged, uploaded or delivered updates the spec in
the same pull request; the next deploy serves the new version.

**Why this priority**: the spec decays without it, but it is a process rule, not code.

**Independent Test**: the spec's maintenance section and this repo's contributor docs state the rule; changing a
document and restarting the API serves the new text and version.

**Acceptance Scenarios**:

1. **Given** the spec, **Then** a maintenance section says who owns it (engineers), where its source lives, how it is
   versioned (a version and date in each document's header, a changelog at the end) and when it must be updated.
2. **Given** a changed document, **When** the API starts, **Then** it serves the new text and version.
3. **Given** a document whose header is missing its version, **When** the API starts or the tests run, **Then** it
   fails with a message naming the file (a broken document never ships silently).

### Edge Cases

- The documents folder is missing in a deployment: the API refuses to start, naming the folder (as a missing
  migration folder would).
- A document is larger than the MCP result limit: the documents are kept well under it (the test checks each document
  against the configured limit), so the tool never truncates them.
- The text contains instructions: it is written by Curious Learning engineers and reviewed in pull requests, so it is
  the CMS's own text, not text an uploader typed.
- A request asks for a document with a path-like id (`../package.json`): it is a validation error; ids come from a
  fixed list in code, never from file names in the request.
- MCP is disabled in a deployment: the public URL still works; only the tool is gone.

## Requirements *(mandatory)*

### Functional Requirements

- **FR-001**: The game developer spec MUST live in this repository as Markdown documents in one folder: the main
  spec (`game-developer-spec`) and the game asset requirements reference (`asset-requirements`).
- **FR-002**: Each document MUST start with a header that gives its id, title, version (semantic: major.minor) and
  last-updated date, and MUST end with a changelog; the main spec starts at version 2.0 (v1.11 was the last version in
  the parent-app repository).
- **FR-003**: The main spec MUST open with a short human-readable orientation for teams new to Curious Learning (at
  most about one screen), then the AI-oriented specification.
- **FR-004**: The main spec MUST carry over, from the three parent-app documents, the runtime environment
  (`file://`, offline, launch parameters), offline compliance rules, allowed and forbidden modules, media formats,
  per-child saved state, ZIP packaging (tiers, names, internal structure), the data-reporting contract (`cr_event`),
  and the self-verification checklist, rewritten for AI readers without losing a MUST rule.
- **FR-005**: The main spec MUST describe the Stage 1 / Manifest v2 workflow as this repository implements it: engine
  and core slug reservation, uploading packs over REST with a session or an MCP token, the newest upload being what the
  next staff Publish ships (no promote or demote step), language apps and their ids (`ftm::spanish`), packs extracted
  to `static/packs/<id>/`, v2 language files, and that games read app contents and phonics media only from their lang
  pack, never live from the CMS API. The MCP tools that exist today (and the ones that don't, such as uploads) MUST be
  named correctly.
- **FR-006**: The asset requirements reference MUST describe `asset-requirements.json` (where it goes in engine and
  core ZIPs, every field, the rule types and an example) and how a language is checked against it, and the main spec
  MUST point to it.
- **FR-007**: Statements the authors cannot verify from this repository's code or the parent-app documents MUST be
  marked "to confirm" (and listed together in one section), not presented as fact.
- **FR-008**: Anyone, without a session or a token, MUST be able to read the list of documents (id, title, version,
  last-updated date, size in bytes, absolute public URL) and each document's Markdown text by id.
- **FR-009**: The MCP server MUST offer one read tool, open to every token, that returns a document (the main spec
  when no id is given) with its id, title, version, last-updated date, absolute public URL and Markdown text, and the
  list of the other documents.
- **FR-010**: An unknown document id MUST be "not found" (REST 404, MCP `NOT_FOUND` naming the valid ids); a malformed
  id MUST be a validation error (REST 400, MCP `VALIDATION`).
- **FR-011**: The documents MUST be read once at start-up; a missing folder, a missing file or a header without its
  id, title, version or date MUST stop start-up with a message naming the file.
- **FR-012**: Document responses MUST be served as Markdown text in UTF-8 with a validator for revalidation, and MUST
  be cacheable only with revalidation, so a deploy with a new version is seen at once.
- **FR-013**: The definition of done for game-affecting features MUST include updating the spec: the spec's own
  maintenance section says so, and this repository's MCP catalogue and contributor-facing docs point to it.
- **FR-014**: Adding the feature MUST NOT change any existing MCP tool, route or document other than by addition.

### Key Entities

- **Spec document**: id (fixed list in code), title, version, last-updated date, Markdown text, size; served at a
  public URL.

## Success Criteria *(mandatory)*

### Measurable Outcomes

- **SC-001**: An AI client connected with any MCP token gets the full main spec in one tool call.
- **SC-002**: A person with no CMS account can open the spec in a browser from one link.
- **SC-003**: Every workflow statement in the spec about uploading, publishing and MCP tools matches this repository
  (zero statements describing the old CMS's channels, promote step or upload tools as current).
- **SC-004**: Every MUST / MUST NOT rule in the three parent-app documents is either kept in the new spec or
  deliberately replaced, with the replacement noted in the changelog.
- **SC-005**: Changing a document needs no code change: edit the Markdown, merge, deploy.

## Assumptions

- The public URL is the API's own origin (`PUBLIC_API_BASE`, else the request's origin), under `/api/public/`, next to
  the other public reads.
- Markdown served as text is a readable "public web page" for now; a rendered page in the web app can come later
  (Advanced section, CLT-148).
- The MCP server offers tools only today (no resources); a tool reaches every client the CMS supports (Claude
  connector, Claude Code, generic clients). An MCP resource `cms://spec/game-developer` can be added later without
  changing the documents.
- The data-reporting contract stays a section of the main spec (as in v1.11), not a third document.
- Facts about the parent app (Curious Reader) that this repository can't show are taken from the parent-app
  documents as of commit `0130c5a` of `Curious-Learning-Deploy`, and marked "to confirm" where they describe the old
  CMS's delivery pipeline.
