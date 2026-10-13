# Feature Specification: Public phonics audio

**Feature Branch**: `011-public-phonics-audio` (stacked on `010-app-management`)
**Created**: 2026-10-14
**Status**: Draft
**Input**: Cross-project contract [contracts/app-management-contract.md](contracts/app-management-contract.md), **§5
(v3)**, "Public phonics audio" and "Schema annotation `x-cms-source`" (copied from
`docs/app-management/contract.md`, sha256 `a74fae4b…e164fd`).

## Summary

The CMS content form lets editors pick a grapheme sound's or a word's audio for an app's content (contract §5). The
value written into the content document is a URL the game fetches **without the CMS session, from its own origin**.
This API therefore:

1. serves the audio of a grapheme sound and of a word at two public, credential-free, any-origin URLs;
2. gives every `Sound` (also inside a word's segments) and every `Word` a `publicAudioUrl`, the absolute URL of that
   audio, or `null` when there is none;
3. accepts app schemas that carry the `x-cms-source` annotation keyword (FTM content schema 2.1.0).

## User Scenarios & Testing *(mandatory)*

### User Story 1 - A launched game plays CMS audio without credentials (Priority: P1)

A content document references `https://<api>/api/public/words/<id>/audio`. The game, running on another origin and
holding no CMS session, fetches it (directly or through its service worker) and plays it.

**Why this priority**: without it, audio picked in the CMS cannot reach the game at all.

**Independent Test**: upload audio to a seeded sound and to a word as an editor; fetch both public URLs anonymously
from a foreign origin; the bytes, type and CORS headers are right.

**Acceptance Scenarios**:

1. **Given** a sound with audio, **When** anyone GETs `/api/public/graphemes/{graphemeId}/sounds/{soundId}/audio`
   without credentials from any origin, **Then** 200, the stored bytes, `Content-Type` = the stored type,
   `Access-Control-Allow-Origin: *`, no `Access-Control-Allow-Credentials`, `Cache-Control: no-cache` and an `ETag`.
2. **Given** a word with audio, **When** anyone GETs `/api/public/words/{wordId}/audio`, **Then** the same.
3. **Given** a previous response's `ETag`, **When** the same URL is requested with `If-None-Match: <etag>`, **Then**
   304 with no body, still with the CORS, cache and `ETag` headers.
4. **Given** the audio is replaced (same or other type), **When** it is requested with the old `ETag`, **Then** 200
   with the new bytes, type and a different `ETag`.
5. **Given** a CORS preflight for either path from any origin, **Then** 204 with `Access-Control-Allow-Origin: *`,
   `Access-Control-Allow-Methods: GET, OPTIONS`, and no credentials header.
6. **Given** a signed-in CMS session from the CMS origin, **When** it requests the public path, **Then** the response
   is still `Access-Control-Allow-Origin: *` without credentials.
7. **Given** an unknown grapheme, sound or word id, a sound of another grapheme, an entity without audio, or a stored
   file that has disappeared, **Then** 404 JSON in the error envelope, with `Access-Control-Allow-Origin: *`.
8. **Given** a malformed id in either path, **Then** 400 JSON, with `Access-Control-Allow-Origin: *`.
9. **Given** the per-IP limit for `/api` is reached, **Then** the public audio paths answer 429 like the rest of
   `/api`.
10. **Given** either object-store driver (local directory or GCS), **Then** the responses above are identical.

### User Story 2 - The CMS lists audio links to pick from (Priority: P1)

The content form's "audio" picker (cl-cms-app) offers each grapheme sound and word that has audio, and writes its
`publicAudioUrl` into the document. The URL must be absolute and point at the public endpoint.

**Independent Test**: list graphemes and words; every sound and word with audio carries an absolute
`publicAudioUrl` for its public path; those without audio carry `null`.

**Acceptance Scenarios**:

1. **Given** a sound without audio, **Then** every response carrying it (`GET /api/graphemes`, grapheme reads and
   writes, sound writes, word segments) has `"publicAudioUrl": null`.
2. **Given** a sound with audio, **Then** its `publicAudioUrl` is
   `<base>/api/public/graphemes/{graphemeId}/sounds/{soundId}/audio`, in every response carrying it, including the
   `PUT …/audio` answer and word segments.
3. **Given** a word with audio, **Then** its `publicAudioUrl` is `<base>/api/public/words/{wordId}/audio`; without
   audio `null`.
4. **Given** `PUBLIC_API_BASE` is set, **Then** `<base>` is that value; otherwise it is the request's origin
   (protocol and host, honouring `TRUST_PROXY`), exactly as for a content's `publicUrl`.
5. **Given** audio is removed, **Then** `publicAudioUrl` becomes `null`.

### User Story 3 - App schemas annotated with `x-cms-source` are accepted (Priority: P1)

ftm-cms releases content schema 2.1.0, which annotates `StoneText`, `PromptText` and `PromptAudio` with
`x-cms-source`. Registering or reloading that schema must work, and the annotation never changes validation.

**Independent Test**: a schema using `x-cms-source` (string and array values) compiles in strict mode; documents
validate exactly as without it.

**Acceptance Scenarios**:

1. **Given** a schema with `"x-cms-source": "grapheme"` and `"x-cms-source": ["grapheme","word"]` on string
   properties and next to a `$ref`, **When** it is checked, **Then** it compiles.
2. **Given** that schema, **When** a document whose annotated values are any strings is validated, **Then** it is
   valid; a document breaking another rule is invalid as before.
3. **Given** an admin uploads such a schema through `POST /api/apps`, **Then** 201.

### Edge Cases

- A sound id that exists but belongs to another grapheme → 404 (never served under the wrong grapheme).
- The row says there is audio but the stored object is gone → 404 (as the signed-in audio route).
- `If-None-Match` with a list or a weak form of the current tag → 304; `*` → 304 when there is audio; a stale tag → 200.
- A path in other letter case (`/API/Public/Words/…`) reaches the same route and gets the same CORS treatment.
- `HEAD` answers like `GET` without the body (Express default).
- Unknown values of `x-cms-source` (or a non-string value) do not make a schema invalid; the keyword is an annotation.

## Clarifications

### Session 2026-10-14

Decisions this spec takes where contract §5 is silent (none changes the contract's behaviour):

- Q: How is the `ETag` computed? → A: a strong tag from the SHA-256 of the served bytes, so it is identical for every
  object-store driver and changes whenever the file's bytes change. Freshness (`If-None-Match`, lists, weak
  comparison, `*`) follows HTTP as Express implements it.
- Q: `Cache-Control` on error responses? → A: every response of the public audio paths carries
  `Cache-Control: no-cache` (errors too), so nothing is reused without asking the API again.
- Q: Where does the `publicAudioUrl` base come from? → A: the same rule as `publicUrl`: `PUBLIC_API_BASE`, else the
  request's protocol and host. The rule moves to shared HTTP infrastructure so both features use one function.
- Q: Is `x-cms-source` given a `schemaType`? → A: no; the contract registers it as a pure annotation
  (`ajv.addKeyword({ keyword: 'x-cms-source' })`), so unexpected values never block a schema.
- Q: Byte-range requests? → A: not in the contract; out of scope (whole file, 200 or 304). Recorded as a follow-up.

## Requirements *(mandatory)*

### Functional Requirements

- **FR-001**: `GET /api/public/graphemes/{graphemeId}/sounds/{soundId}/audio` MUST return the sound's stored audio
  bytes with its stored `Content-Type`, without any credential.
- **FR-002**: `GET /api/public/words/{wordId}/audio` MUST return the word's stored audio bytes with its stored
  `Content-Type`, without any credential.
- **FR-003**: Both paths MUST get the any-origin CORS treatment of `/api/public/contents/{id}`:
  `Access-Control-Allow-Origin: *` on every response (errors and preflights included), never
  `Access-Control-Allow-Credentials`, preflights answered 204 with `GET, OPTIONS`.
  They MUST never send `Vary: *` (contract §5: a service worker's `cache.add` rejects it).
- **FR-004**: Successful responses MUST carry `Cache-Control: no-cache` and an `ETag`; a request whose
  `If-None-Match` matches MUST get 304 without a body.
- **FR-005**: Unknown grapheme, sound or word, a sound of another grapheme, no audio, or a missing stored object MUST
  be 404 in the error envelope; a malformed id MUST be 400.
- **FR-006**: Both paths MUST be rate limited by the general `/api` limiter.
- **FR-007**: Both paths MUST behave the same with the local and the GCS object-store drivers.
- **FR-008**: `Sound` MUST gain `publicAudioUrl` (string or `null`) everywhere a Sound appears, including
  `WordSegment.sound`; `Word` MUST gain `publicAudioUrl`. Absolute, built from `PUBLIC_API_BASE` or the request's
  origin like `publicUrl`; `null` exactly when `hasAudio` is false. Nothing else in the phonics responses changes.
- **FR-009**: The apps feature's Ajv MUST register `x-cms-source` as an annotation keyword so schemas using it compile
  in strict mode; it MUST NOT affect validation.
- **FR-010**: `docs/openapi.yaml` MUST document both operations (public, `x-roles: []`, 400/404/429, headers) and the
  new fields; the contract test MUST pass.
- **FR-012**: The seeded FTM app's schema MUST be the LF bytes of ftm-cms 702627c9 `content-schema.json`
  (x-schema-version 2.1.0); the seeded English starter content MUST validate against it and be stamped 2.1.0.
- **FR-011**: The accepted MVP risk (anyone with a link can fetch that audio) MUST be recorded next to the existing
  risks (this spec's Assumptions and the OpenAPI operation descriptions).

### Key Entities

- **Sound** (grapheme–phoneme correspondence): gains the derived `publicAudioUrl`.
- **Word**: gains the derived `publicAudioUrl`.
- No table or migration changes.

## Success Criteria *(mandatory)*

- **SC-001**: Audio uploaded in the CMS is fetchable anonymously from a foreign origin, byte-identical, with the stored
  type, for sounds and words.
- **SC-002**: A repeated fetch with the returned `ETag` costs no body (304).
- **SC-003**: `npm run typecheck`, `npm run lint`, `npm run test:coverage` (≥ 80 %), `npm run test:db` and
  `npm run build` pass at every task commit.
- **SC-004**: The FTM 2.1.0-style schema with `x-cms-source` compiles and its documents validate as before.

## Assumptions

- Grapheme, sound and word ids are random UUIDs; audio files are at most 5 MB (spec 009) and are served whole.
- Known MVP risk (same as contents, contract §5): anyone with a public audio link can fetch that audio; ids are
  random UUIDs. Accepted for now.
- The existing signed-in audio routes (`/api/graphemes/…/audio`, `/api/words/…/audio`) are unchanged.
- The FTM seed fixture moves to content schema 2.1.0 (ftm-cms 702627c9, sha256 `f149c308…9946ce`, no `$id`,
  `x-cms-source` on `StoneText`, `PromptText`, `PromptAudio`); the seeded app becomes 2.1.0 and the English slice must
  still validate (FR-012). `db:seed` never overwrites an existing app: an existing local database keeps 2.0.0 until
  `db:reset` or a schema reload.
