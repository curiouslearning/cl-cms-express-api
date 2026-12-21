# Feature Specification: Input hardening: NUL refused, database errors logged without values, letter pictures checked (issue #149)

**Feature Branch**: `149-input-hardening` (from `origin/develop` at `9958725`)

**Created**: 2026-12-21

**Status**: Ready (clarified and analysed by the agent from the issue, the code and the living documents; see
Clarifications)

**Input**: GitHub issue #149 in curiouslearning/cl-cms-express-api ("Input hardening: NUL answers 500, error logs
print request values, grapheme images unchecked"), found in the 2026-12-18 test of `develop`. A NUL character (U+0000)
in text input answers `500 INTERNAL_ERROR` on REST, `INTERNAL` "Try once more" over MCP and 500 on two public OAuth
routes, because Postgres text cannot hold it and no input check refuses it. The error log line of that 500 prints the
failed query's parameters (request values, emails). A letter picture is stored whatever its bytes are, while audio
is checked against its declared type.

**Issue**: #149 in curiouslearning/cl-cms-express-api; the folder number matches it. A bug fix (milestone
Hardening), not a roadmap feature. No Jira ticket matches it.

**Requirements touched**: R-41 (all input validated before use; one error envelope; OAuth and MCP in their own
formats), R-45 (JSON logs without secrets), R-11 (a letter's picture within type limits), R-38 (MCP tools run the
same rules as REST), R-39 (the OAuth endpoints). No new id: the requirements are unchanged, and the code now meets
them for NUL, for database error lines and for picture content. No new route, table, migration or error code.

**Scope**: this repository only. The web app does not change: after this change it shows the API's validation
message instead of "Internal server error"; showing a refusal on its field is issue #151.

## Clarifications

### Session 2026-12-21 (decision of the project owner)

- Q: The issue asks to "keep the database error's own message" in the log line. Is it kept? → A: **No, it is left
  out, as the code already intends** (decided by Bernhard on 2026-12-21). A driver message can quote a value
  (`invalid input syntax for type uuid: "…"`) and a unique-key error's detail names the value, so neither is logged.
  The line keeps what identifies the failure without any value: the error's name, the SQLSTATE code, the routine,
  and the table, column and constraint names. This departs from the issue's text; the pull request says so.

### Session 2026-12-21 (clarify, answered by the agent from the issue, the code and the living documents)

- Q: Which characters are refused? → A: **U+0000 only.** Postgres text cannot hold it; U+0001 to U+001F are stored
  (out of the issue's scope). The three features that already refuse control characters in their own fields
  (`apps.definition.ts`, `content-items.pack-entries.ts`, `v2-format.paths.ts`) are unchanged.
- Q: Where does the REST check sit? → A: **One middleware in each mount's chain, after its access guards and its JSON
  body parser, before its router** (`src/app.ts`), on every mount except the MCP endpoint (JSON-RPC: it checks a
  tool's input itself) and the three OAuth mounts (they answer in RFC shapes: their own validation refuses NUL; the
  two discovery documents read no input). A route added later is covered without code of its own; so is
  `GET /api/audit-log` (#155). An unauthenticated request is still refused 401 first.
- Q: What does it look at? → A: **The URL path, the query (keys and values) and the JSON body (every string and
  every key, at any depth).** A multipart body is not parsed before its route, so `parseMultipart` refuses a text
  field or a file name holding NUL itself, with the body's refusal (the independent review, T009: `POST
  /api/content-items` reads its text fields and stores the file name). Never file bytes; MCP's base64 media text
  cannot hold NUL (it would not be base64). Express 5 decodes `%00` into U+0000 in the query and the route parameters, and Node's HTTP parser
  refuses a raw NUL byte in a URL, so a NUL in the path can only arrive as `%00`, which the check looks for in the raw
  path. Headers cannot carry a raw NUL (Node refuses them), but a cookie can carry an escaped one, `%00`, which the
  session code decodes before any mount: a session cookie whose value holds NUL reads as no cookie (the independent
  review, T010: `__session=%00` answered 500 on Postgres on `/api/me` and every signed-in route).
- Q: What does the refusal say? → A: **`400 VALIDATION_ERROR`**, with a message naming the part ("The request body
  cannot contain the NUL character (U+0000)", "The query string …", "The URL path …") and `details` listing the
  places as `{ path, message }`, the path relative to that part, as the route's own Zod parse would give it
  (`["displayNameNative"]`, `["segments", 0]`, `["language"]`; `[]` for the URL path). A key holding NUL is named by
  the object that holds it ("A key must not contain …"). At most 20 places are listed, in document order. The parts
  are checked in the order path, query, body, and the first one holding a NUL is reported. The brief proposed a
  location prefix in the path (`body.displayNameNative`); it is not taken, because `ValidationError` is meant to have
  "the same code and `details` shape as a schema validation failure, so clients handle both alike" (`errors.ts`), and
  the web app joins `details` into "field: message".
- Q: Routes that already refuse `%00` themselves (`/api/public/developer-spec/%00`, `/api/public/contents/%00`)? →
  A: **The shared check answers first, `400 VALIDATION_ERROR`.** No existing scenario sends `%00`, so none pins
  another code (searched).
- Q: MCP? → A: **The registry refuses a NUL anywhere in a tool's input before the tool's schema parse**:
  `VALIDATION`, "The input contains the NUL character (U+0000), which text cannot hold", then the usual hint, with
  the same `details`. The handler does not run; nothing is stored; a write tool's `mcp tool write` line says
  `ok: false`, as for any refused write.
- Q: OAuth? → A: **Every text field of the OAuth schemas refuses NUL**, in each endpoint's existing error shape:
  `POST /api/oauth/register` answers `invalid_client_metadata` naming the field (`invalid_redirect_uri` for
  `redirect_uris`); `GET` and `POST /api/oauth/authorize` answer the 400 HTML error page; `/token` and `/revoke` answer
  `invalid_request`. The form bodies of `/authorize`, `/token` and `/revoke` are parsed inside the router, so only
  the schemas can see them.
- Q: Gameplay documents (`/api/apps`)? → A: **Checked like any other body.** They are stored in `json` columns, which
  Postgres lets hold an escaped NUL (only `jsonb` refuses it), so a document holding one may be stored today (not
  checked by running). After this change it is refused, as the issue asks ("every REST route"). Documents already
  stored are not touched.
- Q: How is the log line fixed? → A: **`errorFields` (`src/shared/http/logging.ts`) recognises the query builder's
  wrapper and any error whose `cause` is a driver error.** drizzle-orm 0.45.3's `DrizzleQueryError` never sets its
  own name, so it is logged as `Error` and missed every current check; its `cause` is the pg driver's error (named
  `error`, the protocol message's name). Such an error is logged as `DrizzleQueryError` with the driver's SQLSTATE
  `code`, `routine`, `table`, `column` and `constraint` when given, never a message, `detail`, `hint`, `where` or the
  parameters. An `Error` placed in any log field (`redact`) follows the same rule. Every line built with
  `errorFields` is covered: the error handler's `unexpected error` and `request failed`, MCP's `mcp tool failed`, the
  audit log's `audit entry not recorded`, revisions' and the Home summary's lines, and (the independent review, T012)
  the start-up sync's two warnings, which logged `error.message` as text and could carry a failed query's documents
  and `updatedBy` emails.
- Q: Which log lines stay as they are? → A: The `request completed` line keeps the signed-in user's email (DEVSPEC
  6.8; it is not a request value). The audit log's `audit entry not recorded` line writes the whole entry, the actor's
  email included, by #63's decision (DEVSPEC 40.2: the log keeps the entry that could not be stored); its error goes
  through `errorFields`. Lines that log an object-store, pool, shutdown, deployment-mark or readiness (`select 1`)
  error's message carry no request value and are unchanged. So error lines hold no request value, but two lines do
  hold an email on purpose (the independent review, T014).
- Q: How are pictures checked? → A: **Like audio: the first bytes against the declared type**, in
  `src/shared/http/media-types.ts`: PNG `89 50 4E 47 0D 0A 1A 0A`, JPEG `FF D8 FF`, WebP `RIFF`, four bytes, `WEBP`. A
  mismatch is `415 UNSUPPORTED_MEDIA_TYPE` "The file's content is not image/png: its first bytes do not match that
  format". REST `PUT /api/graphemes/{id}/image` and MCP `library_set_image` both reach it (`app.ts` wires the tool's
  `setGraphemeImage` to phonics `putGraphemeImage`); MCP answers it as `VALIDATION`.
- Q: Were pictures left out of the content check on purpose (a product decision)? → A: **No.** The audio check came
  from a review fix (spec 019 T021: "an upload's declared type was trusted without looking at its bytes"); DEVSPEC
  13.2's "Images get no content check" describes the code as built; spec 021 FR-015 says only that MCP images use
  REST's types and limits. Nothing says pictures were left out on purpose, and the issue asks for the check.
- Q: Stored data? → A: **Untouched.** No migration; pictures uploaded before are not checked or removed.
- Q: Which tests (TESTSPEC 2.1, each rule once at the lowest layer)? → A: The NUL rule in a service scenario of the
  helper (strings, arrays, keys, any depth, a very deep body, the 20-place limit, clean text and other control
  characters pass). REST wiring in one API file: a body write (`POST /api/languages`, the issue's example, and nothing
  is created), a query, a path, and the access guard answering first. MCP wiring: one scenario through
  `languages_create`. OAuth wiring: the two public routes the issue names (register, `GET /authorize`) and the token
  endpoint's form body. `npm run test:db` runs every API and MCP scenario on Postgres, so these are the issue's
  "database test". Logs: a service scenario on the real classes (drizzle's wrapper around a pg driver error) next to
  the existing one, and one Postgres scenario on a query that really fails. Pictures: the signatures at the
  media-types layer, one API scenario for the 415, and one row in the MCP image tool's refusal outline. Test helpers
  that upload pictures start them with a real header, as T021 did for audio.

### Session 2026-12-21 (analyze, answered by the agent)

- Q: Does every FR have a task? → A: FR-001 and FR-002 in T001 (the API scenarios, the 401 one for the order); FR-003
  in T002; FR-004 in T003 (register, the token form and `GET /authorize`; `POST /authorize` and `/revoke` use the
  same `text()` and `required()`); FR-005 in T001 (other control characters pass; multipart bodies are never parsed
  before their route, so the check never sees file bytes); FR-006 and FR-007 in T004; FR-008 in T005; FR-009 needs no
  task (nothing stored changes). The documents in T006 to T008.
- Q: Does the contract change? → A: No route, schema, status or code. `docs/openapi.yaml` gets two sentences (T007):
  the `400` says text cannot hold U+0000, and the picture upload says its first bytes are checked; its `415` is
  already listed. `VALIDATION_ERROR` and `UNSUPPORTED_MEDIA_TYPE` are already in the `Error` enum.
- Q: The PRD? → A: Unchanged. R-41 already asks that all input be validated before use, R-45 that logs hold no
  secrets, R-11 that pictures stay within type limits; this branch makes them true in three more cases.
- Q: Does the new `Mount.nulCheck` change the contract test's view of the mounts? → A: No: it compares paths, access
  and roles; the flag adds a middleware only.
- Q: Constitution IV says input is parsed with Zod before use. → A: The new check runs before the routes' own Zod
  parse and does not replace it; MCP and OAuth refuse in their Zod-based validation paths.
- Q: Any CRITICAL finding? → A: None. One inconsistency fixed in the artifacts: T007 first said a `415` was to be
  added to the picture upload; it is already there, so only its description changes.

## User Scenarios & Testing *(mandatory)*

### User Story 1 - Text holding a NUL is refused clearly, never with a 500 (Priority: P1)

A staff member, an AI client or an OAuth client sends text that holds U+0000. The API refuses it with a clear
validation error in the endpoint's own format, saying where the character is, and stores nothing. It never answers
"Internal server error", and an AI client is never told to retry something that cannot work.

**Why this priority**: it breaks "bad input is a 400, never a 500" on every route the 2026-12-18 test tried, two of
them public.

**Independent Test**: send a NUL in a body field, a query value and a path segment on REST, in a tool's input over
MCP, and to the public OAuth routes; each answers its validation error, on Postgres as on the mocks.

**Acceptance Scenarios**:

1. **Given** an editor, **When** they create a language whose `displayNameNative` is `"a\u0000b"`, **Then** the answer
   is `400 VALIDATION_ERROR` naming `displayNameNative`, and no language is created.
2. **Given** an editor, **When** they list phonemes with `?language=%00`, **Then** the answer is `400
   VALIDATION_ERROR` naming `language`.
3. **Given** an editor, **When** they read `/api/library/snapshots/%00`, **Then** the answer is `400
   VALIDATION_ERROR` for the URL path.
4. **Given** no sign-in, **When** a request with a NUL reaches a signed-in route, **Then** it is refused `401` first.
5. **Given** an `edit` token, **When** it calls `languages_create` with a `displayName` holding NUL, **Then** the tool
   answers `VALIDATION` with the next-step hint, and no language is created.
6. **Given** no sign-in, **When** a client registers with a `client_name` holding NUL, **Then** the answer is `400
   invalid_client_metadata`.
7. **Given** no sign-in, **When** a browser opens `/api/oauth/authorize?client_id=%00`, **Then** the answer is the 400
   HTML error page.
8. **Given** no sign-in, **When** a client posts a token request form with a NUL in a field, **Then** the answer is
   `400 invalid_request`.
9. **Given** a contributor, **When** they upload a language pack whose `langCode` field holds NUL, **Then** the answer
   is `400 VALIDATION_ERROR` naming `langCode` (it used to answer 500 on Postgres; T009).
10. **Given** a session cookie `%00`, **When** it is sent to `/api/me` and a signed-in route, **Then** the caller is
   anonymous (200 signed out, 401), never 500 (T010).

---

### User Story 2 - The error log never carries request values (Priority: P2)

Whoever reads the log of an unexpected database failure sees what failed (the error's name, its SQLSTATE code and
routine, the table, column or constraint) and never a value from the request: no field text, no email, no query
parameter.

**Why this priority**: the 500 lines of the 2026-12-18 test printed request values and emails; the log is read more
widely than the database.

**Independent Test**: build the log fields of a query that failed on Postgres with a value in its parameters; the
value is not in them, the SQLSTATE code is.

**Acceptance Scenarios**:

1. **Given** a query that fails on Postgres with an email among its parameters, **When** its error's log fields are
   built, **Then** they name `DrizzleQueryError` and the SQLSTATE code and do not contain the email.
2. **Given** the query builder's error wrapping a driver error that names a table, a column, a constraint and a
   detail quoting a value, **When** its log fields are built, **Then** they hold the table, column and constraint
   names and neither the detail, the message nor the parameters.
3. **Given** an ordinary error, **When** its log fields are built, **Then** its message is kept (unchanged).

---

### User Story 3 - A letter picture must be what it says it is (Priority: P3)

An editor or an AI client uploads a letter picture. A file whose first bytes are not those of its declared type (a
text or HTML file sent as `image/png`, a WebP sent as PNG) is refused, so a broken picture never reaches a game.

**Why this priority**: minor (served with `nosniff` and a strict CSP, so no script runs), but a game can receive a
broken picture, and the web app shows one with no message.

**Independent Test**: upload a text file as `image/png` over REST and over MCP; both are refused and the letter keeps
no picture; real PNG, JPEG and WebP files are accepted.

**Acceptance Scenarios**:

1. **Given** the first bytes of a real PNG, JPEG or WebP file, **When** they are checked against their own type,
   **Then** the check passes.
2. **Given** bytes of another format, plain text or too few bytes, **When** they are checked against an image type,
   **Then** the check fails with 415 naming the type.
3. **Given** an editor, **When** they upload a text file as `image/png` to a letter, **Then** the answer is `415
   UNSUPPORTED_MEDIA_TYPE` and the letter has no picture.
4. **Given** an `edit` token, **When** it calls `library_set_image` with text bytes as `image/png`, **Then** the tool
   answers `VALIDATION` and the letter has no picture.

### Edge Cases

- A NUL in an object key: refused, named by the object that holds it.
- A body nested very deeply (as deep as the JSON parser accepts): checked without running out of stack.
- A body with thousands of NULs: refused, with the first 20 places listed.
- `%2500` in a URL decodes to the text `%00`, not a NUL: accepted as before.
- Other control characters (TAB, LF, U+0001): accepted as before.
- A route that already refused `%00` with its own error now answers the shared `VALIDATION_ERROR` first.
- A gameplay document holding NUL, stored before this change, is still served; sending it back unchanged is refused.
- A picture shorter than its type's signature: refused 415. A WebP declared as `image/png`: refused 415.
- Pictures stored before this change: untouched, still served.
- A database error with no driver cause (a connection timeout wrapped by the query builder): logged as
  `DrizzleQueryError` with the cause's code when it has one, never the query's parameters.

## Requirements *(mandatory)*

### Functional Requirements

- **FR-001**: Every REST mount except MCP and OAuth MUST refuse U+0000 in the URL path, in the query (keys and values),
  in the JSON body (every string and every key, at any depth) and in a multipart body's text fields and file names
  with `400 VALIDATION_ERROR`, a message naming the part, and `details` naming at most 20 places, each path relative
  to its part.
- **FR-002**: The check MUST run after the mount's access guards and body parser and before its router.
- **FR-003**: The MCP registry MUST refuse U+0000 anywhere in a tool's input with `VALIDATION`, before the tool's
  schema parse; the handler MUST NOT run.
- **FR-004**: Every OAuth text field MUST refuse U+0000 in the endpoint's existing error shape.
- **FR-005**: Only U+0000 is refused; other control characters and file bytes are not checked by this rule.
- **FR-006**: A database error (the driver's error, the query builder's wrapper, or an error whose cause is a driver
  error) MUST be logged with its name, SQLSTATE code, routine and table, column and constraint names only; never its
  message, detail, hint, where or the query's parameters. Other errors are logged as before.
- **FR-007**: An `Error` placed in any log field MUST follow FR-006.
- **FR-008**: A letter picture's first bytes MUST match its declared type (PNG, JPEG, WebP), else `415
  UNSUPPORTED_MEDIA_TYPE` "The file's content is not <type>: its first bytes do not match that format", on REST and
  through MCP (`VALIDATION`); nothing is stored.
- **FR-009**: Nothing stored changes: no migration, no clean-up of stored pictures or documents.
- **FR-010**: A session cookie whose decoded value holds U+0000 MUST read as no cookie, so nothing is looked up.

## Success Criteria *(mandatory)*

### Measurable Outcomes

- **SC-001**: Every NUL case of User Story 1 answers its validation error in `npm test` and in `npm run test:db`; none
  answers 500 or `INTERNAL`.
- **SC-002**: The log fields of a query that failed on Postgres hold no parameter value.
- **SC-003**: A mislabelled picture is refused over REST and MCP, and the letter keeps no picture.
- **SC-004**: Every existing scenario passes, with only the test helpers' picture bytes made real.

## Assumptions

- Express 5's default query parser decodes `%00` into U+0000, and Node's HTTP parser refuses a raw NUL byte in the
  request line and in headers.
- The web app needs no change to show the new refusals (its client shows `message` and "field: message" from
  `details`).
