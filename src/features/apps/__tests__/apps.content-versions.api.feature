Feature: Content versions and resolved references through the API (spec 017, contract §6, §8.3)
  Every write of a content document stores a content version for a target schema version (default: the active one),
  validated against that version's authoring schema, with its references checked in the content's language and
  resolved. The public URL serves the live content version of the active schema version, and never an unresolved
  reference (every public 200 of this suite is scanned for `{ type, id }` objects, SC-010).

  The seed's FTM app (40000000-0000-4000-8000-000000000001) has revision 1 (2.1.0), active; its English starter
  (50000000-0000-4000-8000-000000000001) has a content version for revision 1 without references. Seeded phonics:
  English graphemes a–z (10000000-0000-4000-8000-0000000000NN), each with one sound (30000000-…-0000000000NN).

  Background:
    Given I am signed in as an admin
    When I POST the FTM definition with the 3.0.0 change at "3.0.0" on base 1 to "/api/apps/40000000-0000-4000-8000-000000000001/schema/versions"
    Then the response status should be 201
    When I POST "/api/apps" with:
      """
      {
        "name": "Reference Game", "url": "https://refs.example.org/",
        "definition": {
          "format": "cms-definition/1", "schemaVersion": "1.0.0",
          "root": { "type": "object", "fields": [
            { "key": "title", "required": true, "node": { "type": "string" } },
            { "key": "letter", "node": { "type": "reference", "to": ["grapheme"] } },
            { "key": "word", "node": { "type": "reference", "to": ["word"] } },
            { "key": "sound", "node": { "type": "reference", "to": ["sound"] } },
            { "key": "any", "node": { "type": "array", "items": { "type": "reference", "to": ["grapheme", "word", "sound"] } } }
          ] }
        }
      }
      """
    Then the response status should be 201
    And I remember the response field "id" as "refs"
    When I POST "/api/words" with:
      """
      { "languageCode": "en", "text": "cat", "segments": ["30000000-0000-4000-8000-000000000003", "30000000-0000-4000-8000-000000000001", "30000000-0000-4000-8000-000000000020"] }
      """
    Then the response status should be 201
    And I remember the response field "id" as "cat"
    When I POST "/api/graphemes" with:
      """
      { "languageCode": "fr", "text": "é" }
      """
    Then the response status should be 201
    And I remember the response field "id" as "frenchGrapheme"
    Given I am signed in as an editor

  # ── Target schema version ────────────────────────────────────────────────────────────────────────────────────

  Scenario: A create without schemaRevision stores a content version for the active revision, served publicly
    When I POST the English starter fixture as "French levels" in "fr" to "/api/apps/40000000-0000-4000-8000-000000000001/contents"
    Then the response status should be 201
    And I remember the response field "id" as "content"
    And the content "{{content}}" should have 1 content version
    When I GET "/api/public/contents/{{content}}" without credentials
    Then the response status should be 200
    And the response body should be exactly the English starter fixture
    And the response header "X-Content-Schema-Version" should be "2.1.0"

  Scenario: Writing for a saved, not active revision validates against it and leaves the served version alone
    When I PATCH "/api/apps/40000000-0000-4000-8000-000000000001/contents/50000000-0000-4000-8000-000000000001" with the English starter fixture converted to the 3.0.0 change for schema revision 2
    Then the response status should be 200
    And the content "50000000-0000-4000-8000-000000000001" should have 2 content versions
    When I GET "/api/public/contents/50000000-0000-4000-8000-000000000001" without credentials
    Then the response status should be 200
    And the response body should be exactly the English starter fixture
    And the response header "X-Content-Schema-Version" should be "2.1.0"
    When I PATCH "/api/apps/40000000-0000-4000-8000-000000000001/contents/50000000-0000-4000-8000-000000000001" with the English starter fixture titled "Not 3.0.0" for schema revision 2
    Then the response status should be 422
    And the error code should be "CONTENT_INVALID"
    And the error message should mention "3.0.0 (revision 2"

  Scenario: Of two saves for the same revision, the newest is served
    When I PATCH "/api/apps/40000000-0000-4000-8000-000000000001/contents/50000000-0000-4000-8000-000000000001" with the English starter fixture titled "One"
    And I PATCH "/api/apps/40000000-0000-4000-8000-000000000001/contents/50000000-0000-4000-8000-000000000001" with the English starter fixture titled "Two"
    Then the response status should be 200
    And the content "50000000-0000-4000-8000-000000000001" should have 3 content versions
    When I GET "/api/public/contents/50000000-0000-4000-8000-000000000001" without credentials
    Then the response field "title" should equal "Two"

  Scenario: An unknown revision is 422 SCHEMA_REVISION_UNKNOWN
    When I PATCH "/api/apps/40000000-0000-4000-8000-000000000001/contents/50000000-0000-4000-8000-000000000001" with:
      """
      { "schemaRevision": 9, "data": { "title": "x" } }
      """
    Then the response status should be 422
    And the error code should be "SCHEMA_REVISION_UNKNOWN"
    And the response field "error.details" should equal { "schemaRevision": 9 }
    When I POST "/api/apps/40000000-0000-4000-8000-000000000001/contents" with:
      """
      { "name": "Nine", "langCode": "en", "schemaRevision": 9, "data": { "title": "x" } }
      """
    Then the response status should be 422
    And the error code should be "SCHEMA_REVISION_UNKNOWN"

  Scenario: A content created only for a not-yet-active revision is not served (409 CONTENT_VERSION_MISSING)
    When I POST the English starter fixture converted to the 3.0.0 change as "Ahead" in "en" for schema revision 2 to "/api/apps/40000000-0000-4000-8000-000000000001/contents"
    Then the response status should be 201
    And I remember the response field "id" as "ahead"
    When I GET "/api/public/contents/{{ahead}}" from origin "http://localhost:5720"
    Then the response status should be 409
    And the error code should be "CONTENT_VERSION_MISSING"
    And the error message should mention "active schema version 2.1.0"
    And the response field "error.details" should be absent
    And the response header "Access-Control-Allow-Origin" should be "*"
    And the response header "Cache-Control" should be "no-store"
    And the response header "X-Content-Schema-Version" should be absent

  # ── PATCH rules (contract §8.3) ──────────────────────────────────────────────────────────────────────────────

  Scenario: A rename alone creates no content version (A18)
    When I PATCH "/api/apps/40000000-0000-4000-8000-000000000001/contents/50000000-0000-4000-8000-000000000001" with:
      """
      { "name": "Renamed" }
      """
    Then the response status should be 200
    And the content "50000000-0000-4000-8000-000000000001" should have 1 content version

  Scenario Outline: schemaRevision or basedOnVersionId without data or a language change is 400
    When I PATCH "/api/apps/40000000-0000-4000-8000-000000000001/contents/50000000-0000-4000-8000-000000000001" with:
      """
      <body>
      """
    Then the response status should be 400
    And the error code should be "VALIDATION_ERROR"

    Examples:
      | body                                                                                  |
      | { "schemaRevision": 1 }                                                               |
      | { "name": "x", "schemaRevision": 1 }                                                  |
      | { "basedOnVersionId": "70000000-0000-4000-8000-000000000001" }                       |
      | { "langCode": "en", "schemaRevision": 1 }                                             |
      | { "schemaRevision": 0, "data": {} }                                                   |
      | { "basedOnVersionId": "not-a-uuid", "data": {} }                                      |

  Scenario: A language change without data writes a version from the live one, its references re-checked
    When I POST "/api/apps/{{refs}}/contents" with:
      """
      { "name": "Letters", "langCode": "en", "data": { "title": "t", "letter": { "type": "grapheme", "id": "10000000-0000-4000-8000-000000000001" } } }
      """
    Then the response status should be 201
    And I remember the response field "id" as "letters"
    When I PATCH "/api/apps/{{refs}}/contents/{{letters}}" with:
      """
      { "langCode": "fr" }
      """
    Then the response status should be 422
    And the error code should be "CONTENT_INVALID"
    And the response field "error.details.0" should equal { "path": "/letter", "code": "REFERENCE_WRONG_LANGUAGE", "message": "The grapheme 10000000-0000-4000-8000-000000000001 does not belong to the language \"fr\"" }
    When I POST "/api/apps/{{refs}}/contents" with:
      """
      { "name": "Plain", "langCode": "en", "data": { "title": "t" } }
      """
    And I remember the response field "id" as "plain"
    And I PATCH "/api/apps/{{refs}}/contents/{{plain}}" with:
      """
      { "langCode": "fr" }
      """
    Then the response status should be 200
    And the response field "langCode" should equal "fr"
    And the content "{{plain}}" should have 2 content versions

  Scenario: A language change for a revision the content has no live version for is 409 CONTENT_VERSION_MISSING
    When I POST the English starter fixture converted to the 3.0.0 change as "Ahead" in "en" for schema revision 2 to "/api/apps/40000000-0000-4000-8000-000000000001/contents"
    And I remember the response field "id" as "ahead"
    And I PATCH "/api/apps/40000000-0000-4000-8000-000000000001/contents/{{ahead}}" with:
      """
      { "langCode": "fr" }
      """
    Then the response status should be 409
    And the error code should be "CONTENT_VERSION_MISSING"
    And the response field "error.details" should equal { "schemaRevision": 1 }

  Scenario: basedOnVersionId must be a version of this content
    When I PATCH "/api/apps/40000000-0000-4000-8000-000000000001/contents/50000000-0000-4000-8000-000000000001" with:
      """
      { "basedOnVersionId": "70000000-0000-4000-8000-0000000000ff", "data": { "title": "x" } }
      """
    Then the response status should be 422
    And the error code should be "CONTENT_VERSION_UNKNOWN"
    And the response field "error.details" should equal { "contentVersionId": "70000000-0000-4000-8000-0000000000ff" }

  # ── References (contract §2.8, §6.5) ─────────────────────────────────────────────────────────────────────────

  Scenario Outline: A reference field takes only a { type, id } of its kinds
    When I POST "/api/apps/{{refs}}/contents" with:
      """
      { "name": "Bad", "langCode": "en", "data": { "title": "t", <field> } }
      """
    Then the response status should be 422
    And the error code should be "CONTENT_INVALID"
    And the response field "error.details.0.path" should equal "<path>"

    Examples:
      | field                                                                         | path      |
      | "letter": "a"                                                                 | /letter   |
      | "letter": { "type": "word", "id": "10000000-0000-4000-8000-000000000001" }    | /letter/type |
      | "letter": { "type": "grapheme", "id": "a" }                                   | /letter/id |
      | "letter": { "type": "grapheme", "id": "10000000-0000-4000-8000-000000000001", "text": "a" } | /letter |

  Scenario: Unknown targets and targets of another language are refused at their paths, with a code
    When I POST "/api/apps/{{refs}}/contents" with:
      """
      { "name": "Bad", "langCode": "en", "data": { "title": "t",
        "letter": { "type": "grapheme", "id": "{{frenchGrapheme}}" },
        "sound": { "type": "sound", "id": "10000000-0000-4000-8000-000000000001" },
        "any": [ { "type": "word", "id": "40000000-0000-4000-8000-0000000000ee" } ] } }
      """
    Then the response status should be 422
    And the error code should be "CONTENT_INVALID"
    And the response field "error.details" should be a list whose "path" values are "/letter, /sound, /any/0"
    And the response field "error.details" should be a list whose "code" values are "REFERENCE_WRONG_LANGUAGE, REFERENCE_NOT_FOUND, REFERENCE_NOT_FOUND"
    And the response field "error.details.0.message" should equal "The grapheme {{frenchGrapheme}} does not belong to the language \"en\""
    And the response field "error.details.1.message" should equal "There is no sound 10000000-0000-4000-8000-000000000001"

  Scenario: A word and a sound of another language are refused too
    Given I am signed in as an admin
    When I POST "/api/phonemes" with:
      """
      { "languageCode": "fr", "label": "/e/", "ipa": "e" }
      """
    And I remember the response field "id" as "frenchPhoneme"
    And I POST "/api/graphemes/{{frenchGrapheme}}/sounds" with:
      """
      { "phonemeId": "{{frenchPhoneme}}" }
      """
    Then the response status should be 201
    Given I am signed in as an editor
    When I POST "/api/apps/{{refs}}/contents" with:
      """
      { "name": "Bad", "langCode": "fr", "data": { "title": "t", "word": { "type": "word", "id": "{{cat}}" }, "sound": { "type": "sound", "id": "30000000-0000-4000-8000-000000000001" } } }
      """
    Then the response status should be 422
    And the response field "error.details" should be a list whose "code" values are "REFERENCE_WRONG_LANGUAGE, REFERENCE_WRONG_LANGUAGE"

  Scenario: Each reference kind is served resolved, valid against the public schema
    When I POST "/api/apps/{{refs}}/contents" with:
      """
      { "name": "All kinds", "langCode": "en", "data": { "title": "t",
        "letter": { "type": "grapheme", "id": "10000000-0000-4000-8000-000000000003" },
        "word": { "type": "word", "id": "{{cat}}" },
        "sound": { "type": "sound", "id": "30000000-0000-4000-8000-000000000003" },
        "any": [ { "type": "sound", "id": "30000000-0000-4000-8000-000000000001" }, { "type": "word", "id": "{{cat}}" }, { "type": "grapheme", "id": "10000000-0000-4000-8000-000000000020" } ] } }
      """
    Then the response status should be 201
    And the response field "data.letter" should equal { "type": "grapheme", "id": "10000000-0000-4000-8000-000000000003" }
    And I remember the response field "id" as "all"
    When I GET "/api/public/contents/{{all}}" without credentials
    Then the response status should be 200
    And the response should validate against the public schema of revision 1 of the app "{{refs}}"
    And the response header "X-Content-Schema-Version" should be "1.0.0"
    And the response field "letter" should equal { "type": "grapheme", "id": "10000000-0000-4000-8000-000000000003", "text": "c", "imageUrl": null, "sounds": [ { "id": "30000000-0000-4000-8000-000000000003", "phoneme": { "label": "c", "ipa": null }, "audioUrl": null } ] }
    And the response field "sound" should equal { "type": "sound", "id": "30000000-0000-4000-8000-000000000003", "phoneme": { "label": "c", "ipa": null }, "audioUrl": null, "grapheme": { "id": "10000000-0000-4000-8000-000000000003", "text": "c" } }
    And the response field "word.text" should equal "cat"
    And the response field "word.segments" should be a list of 3 items
    And the response field "any.0.type" should equal "sound"
    And the response field "title" should equal "t"

  Scenario: A changed target leaves the served snapshot as it was until the next save
    When I POST "/api/apps/{{refs}}/contents" with:
      """
      { "name": "Snapshot", "langCode": "en", "data": { "title": "t", "letter": { "type": "grapheme", "id": "10000000-0000-4000-8000-000000000003" } } }
      """
    And I remember the response field "id" as "snapshot"
    Given I am signed in as an admin
    When I PATCH "/api/graphemes/10000000-0000-4000-8000-000000000003" with:
      """
      { "text": "ch" }
      """
    Then the response status should be 200
    When I GET "/api/public/contents/{{snapshot}}" without credentials
    Then the response field "letter.text" should equal "c"
    Given I am signed in as an editor
    When I PATCH "/api/apps/{{refs}}/contents/{{snapshot}}" with:
      """
      { "data": { "title": "t", "letter": { "type": "grapheme", "id": "10000000-0000-4000-8000-000000000003" } } }
      """
    And I GET "/api/public/contents/{{snapshot}}" without credentials
    Then the response field "letter.text" should equal "ch"

  # ── Public endpoint (contract §6.6) ──────────────────────────────────────────────────────────────────────────

  Scenario: An unversioned content without references is served as stored, without the header
    Given the previous release created the content "Legacy" in "en" of the app "40000000-0000-4000-8000-000000000001" with:
      """
      { "title": "Stored as written" }
      """
    When I GET "/api/public/contents/{{legacy}}" from origin "http://localhost:5720"
    Then the response status should be 200
    And the response should be exactly:
      """
      { "title": "Stored as written" }
      """
    And the response header "X-Content-Schema-Version" should be absent

  Scenario: An unversioned content holding references at the active version's reference fields is 409 CONTENT_NOT_RESOLVED
    Given the previous release created the content "Legacy refs" in "en" of the app "{{refs}}" with:
      """
      { "title": "t", "letter": { "type": "grapheme", "id": "10000000-0000-4000-8000-000000000001" } }
      """
    When I GET "/api/public/contents/{{legacy}}" without credentials
    Then the response status should be 409
    And the error code should be "CONTENT_NOT_RESOLVED"
    And the error message should mention "never resolved"
    And the response header "Access-Control-Allow-Origin" should be "*"
    And the response header "Cache-Control" should be "no-store"

  Scenario: The game's origin reads X-Content-Schema-Version: it is exposed on requests and preflights
    When I GET "/api/public/contents/50000000-0000-4000-8000-000000000001" from origin "http://localhost:5720"
    Then the response status should be 200
    And the response header "X-Content-Schema-Version" should be "2.1.0"
    And the response header "Access-Control-Allow-Origin" should be "*"
    And the response header "Access-Control-Expose-Headers" should contain "X-Content-Schema-Version"
    When I send a preflight request for GET "/api/public/contents/50000000-0000-4000-8000-000000000001" from origin "http://localhost:5720"
    Then the response status should be 204
    And the response header "Access-Control-Expose-Headers" should contain "X-Content-Schema-Version"

  # ── Content shapes (contract §8.3) ───────────────────────────────────────────────────────────────────────────

  Scenario: Lists and details show the served version, the live version per revision and the flags
    When I GET "/api/apps/40000000-0000-4000-8000-000000000001/contents"
    Then the response should be a list of 1 item
    And the response list should contain an item matching:
      """
      { "id": "50000000-0000-4000-8000-000000000001", "appId": "40000000-0000-4000-8000-000000000001", "name": "English – starter levels", "langCode": "en", "schemaVersion": "2.1.0", "createdAt": "2026-10-13T00:00:00.000Z", "updatedAt": "2026-10-13T00:00:00.000Z", "schemaRevision": 1, "versions": [ { "id": "70000000-0000-4000-8000-000000000001", "schemaRevision": 1, "schemaVersion": "2.1.0", "createdAt": "2026-10-13T00:00:00.000Z", "createdBy": "admin@curiouslearning.org", "active": true, "schemaOutdated": false, "referencesOutdated": false } ], "schemaOutdated": false, "referencesOutdated": false, "previousReleaseEdit": false, "publicStatus": "served" }
      """
    And the response field "0.publicUrl" should match "/api/public/contents/50000000-0000-4000-8000-000000000001$"
    When I PATCH "/api/apps/40000000-0000-4000-8000-000000000001/contents/50000000-0000-4000-8000-000000000001" with the English starter fixture converted to the 3.0.0 change for schema revision 2
    Then the response status should be 200
    And the response should match:
      """
      { "schemaVersion": "2.1.0", "schemaRevision": 1, "schemaOutdated": false, "publicStatus": "served", "outdatedReferences": [],
        "version": { "contentId": "50000000-0000-4000-8000-000000000001", "schemaRevision": 2, "schemaVersion": "3.0.0", "source": "editor", "basedOnVersionId": null, "live": true, "served": false, "schemaOutdated": true, "hasReferences": true, "createdBy": "editor@curiouslearning.org" } }
      """
    And the response field "version.resolvedAt" should be the same as the response field "version.createdAt"
    And the response field "resolvedAt" should be the same as the response field "version.createdAt"
    And the response field "data.Levels.0.Puzzles.0.targetstones.0.StoneText" should equal { "type": "grapheme", "id": "10000000-0000-4000-8000-000000000001" }
    And the response field "versions" should be a list whose "schemaRevision" values are "1, 2"
    And the response field "versions" should be a list whose "active" values are "true, false"
    And the response field "versions" should be a list whose "schemaOutdated" values are "false, true"
    When I GET "/api/apps/40000000-0000-4000-8000-000000000001/contents/50000000-0000-4000-8000-000000000001"
    Then the response field "version.schemaRevision" should equal 1
    And the response field "data" should be exactly the English starter fixture
    When I GET "/api/apps/40000000-0000-4000-8000-000000000001/contents/50000000-0000-4000-8000-000000000001?schemaRevision=2"
    Then the response status should be 200
    And the response field "version.schemaRevision" should equal 2
    And the response field "schemaRevision" should equal 1
    And the response field "data.Levels.0.Puzzles.0.prompt.PromptAudio.type" should equal "sound"

  Scenario: A detail for a revision the content has no version for is 404; a malformed revision 400
    When I GET "/api/apps/40000000-0000-4000-8000-000000000001/contents/50000000-0000-4000-8000-000000000001?schemaRevision=2"
    Then the response status should be 404
    And the error code should be "NOT_FOUND"
    When I GET "/api/apps/40000000-0000-4000-8000-000000000001/contents/50000000-0000-4000-8000-000000000001?schemaRevision=7"
    Then the response status should be 404
    When I GET "/api/apps/40000000-0000-4000-8000-000000000001/contents/50000000-0000-4000-8000-000000000001?schemaRevision=0"
    Then the response status should be 400
    When I GET "/api/apps/40000000-0000-4000-8000-000000000001/contents/50000000-0000-4000-8000-000000000001?schemaRevision=x"
    Then the response status should be 400

  Scenario: The public status names each case of contract §6.6
    When I POST the English starter fixture converted to the 3.0.0 change as "Ahead" in "en" for schema revision 2 to "/api/apps/40000000-0000-4000-8000-000000000001/contents"
    Then the response should match:
      """
      { "schemaRevision": null, "schemaOutdated": true, "publicStatus": "missing-version", "schemaVersion": "3.0.0", "version": { "schemaRevision": 2, "served": false } }
      """
    Given the previous release created the content "Legacy" in "en" of the app "40000000-0000-4000-8000-000000000001" with:
      """
      { "title": "Stored as written" }
      """
    When I GET "/api/apps/40000000-0000-4000-8000-000000000001/contents/{{legacy}}"
    Then the response should match:
      """
      { "schemaRevision": null, "versions": [], "schemaOutdated": true, "publicStatus": "legacy", "version": null, "resolvedAt": null, "data": { "title": "Stored as written" } }
      """
    Given the previous release created the content "Legacy refs" in "en" of the app "{{refs}}" with:
      """
      { "title": "t", "letter": { "type": "grapheme", "id": "10000000-0000-4000-8000-000000000001" } }
      """
    When I GET "/api/apps/{{refs}}/contents"
    Then the response list should contain an item matching:
      """
      { "name": "Legacy refs", "publicStatus": "not-resolved", "schemaOutdated": true, "versions": [] }
      """
    When I GET "/api/apps/40000000-0000-4000-8000-000000000001/contents"
    Then the response list should contain an item matching:
      """
      { "name": "English – starter levels", "publicStatus": "served" }
      """

  # ── Content-version endpoints (contract §8.3) ────────────────────────────────────────────────────────────────

  Scenario: Listing a content's versions, newest first, and reading one with its document
    When I PATCH "/api/apps/40000000-0000-4000-8000-000000000001/contents/50000000-0000-4000-8000-000000000001" with the English starter fixture titled "One"
    And I remember the response field "version.id" as "one"
    And I PATCH "/api/apps/40000000-0000-4000-8000-000000000001/contents/50000000-0000-4000-8000-000000000001" with the English starter fixture converted to the 3.0.0 change for schema revision 2
    And I GET "/api/apps/40000000-0000-4000-8000-000000000001/contents/50000000-0000-4000-8000-000000000001/versions"
    Then the response status should be 200
    And the response should be a list of 3 items
    And the response list should have "schemaRevision" values "2, 1, 1"
    And the response list should have "live" values "true, true, false"
    And the response list should have "served" values "false, true, false"
    And the response list should have "schemaOutdated" values "true, false, false"
    And the response list should have "source" values "editor, editor, adopted"
    And the response field "2.id" should equal "70000000-0000-4000-8000-000000000001"
    And the response field "1.id" should equal "{{one}}"
    And the response field "0.data" should be absent
    When I GET "/api/apps/40000000-0000-4000-8000-000000000001/contents/50000000-0000-4000-8000-000000000001/versions/70000000-0000-4000-8000-000000000001"
    Then the response status should be 200
    And the response should match:
      """
      { "id": "70000000-0000-4000-8000-000000000001", "schemaRevision": 1, "live": false, "served": false, "referencesOutdated": false, "outdatedReferences": [], "hasReferences": false, "resolvedAt": null }
      """
    And the response field "data" should be exactly the English starter fixture

  Scenario: A version of another content, an unknown or a malformed version id is not found
    When I POST the English starter fixture as "Other" in "fr" to "/api/apps/40000000-0000-4000-8000-000000000001/contents"
    And I remember the response field "version.id" as "otherVersion"
    And I GET "/api/apps/40000000-0000-4000-8000-000000000001/contents/50000000-0000-4000-8000-000000000001/versions/{{otherVersion}}"
    Then the response status should be 404
    When I GET "/api/apps/40000000-0000-4000-8000-000000000001/contents/50000000-0000-4000-8000-000000000001/versions/70000000-0000-4000-8000-0000000000ff"
    Then the response status should be 404
    When I GET "/api/apps/40000000-0000-4000-8000-000000000001/contents/50000000-0000-4000-8000-000000000001/versions/nope"
    Then the response status should be 400
    When I GET "/api/apps/40000000-0000-4000-8000-000000000001/contents/50000000-0000-4000-8000-0000000000ff/versions"
    Then the response status should be 404

  # ── Prepare: copy, then validate (contract §8.3.2) ───────────────────────────────────────────────────────────

  Scenario: Preparing a version for revision 2 copies the served version verbatim and lists every problem; nothing is stored
    When I POST "/api/apps/40000000-0000-4000-8000-000000000001/contents/50000000-0000-4000-8000-000000000001/versions/prepare" with:
      """
      { "schemaRevision": 2 }
      """
    Then the response status should be 200
    And the response should match:
      """
      { "schemaRevision": 2, "schemaVersion": "3.0.0", "basedOnVersionId": "70000000-0000-4000-8000-000000000001", "ok": false }
      """
    And the response field "data" should be exactly the English starter fixture
    And the response field "issues" should be a list of 68 items
    And every item of the response field "issues" should have a "path" matching "/(StoneText|PromptAudio)$"
    And the content "50000000-0000-4000-8000-000000000001" should have 1 content version
    When I PATCH "/api/apps/40000000-0000-4000-8000-000000000001/contents/50000000-0000-4000-8000-000000000001" with the English starter fixture converted to the 3.0.0 change for schema revision 2 based on "70000000-0000-4000-8000-000000000001"
    Then the response status should be 200
    And the response field "version.basedOnVersionId" should equal "70000000-0000-4000-8000-000000000001"
    When I POST "/api/apps/40000000-0000-4000-8000-000000000001/contents/50000000-0000-4000-8000-000000000001/versions/prepare" with:
      """
      { "schemaRevision": 2 }
      """
    Then the response should match:
      """
      { "basedOnVersionId": "70000000-0000-4000-8000-000000000001", "ok": false }
      """

  Scenario: Preparing from a superseded version copies it; a copy that fits the target is ok
    When I PATCH "/api/apps/40000000-0000-4000-8000-000000000001/contents/50000000-0000-4000-8000-000000000001" with the English starter fixture titled "One"
    And I PATCH "/api/apps/40000000-0000-4000-8000-000000000001/contents/50000000-0000-4000-8000-000000000001" with the English starter fixture titled "Two"
    And I POST "/api/apps/40000000-0000-4000-8000-000000000001/contents/50000000-0000-4000-8000-000000000001/versions/prepare" with:
      """
      { "schemaRevision": 1, "fromVersionId": "70000000-0000-4000-8000-000000000001" }
      """
    Then the response status should be 200
    And the response should match:
      """
      { "schemaRevision": 1, "basedOnVersionId": "70000000-0000-4000-8000-000000000001", "ok": true, "issues": [] }
      """
    And the response field "data" should be exactly the English starter fixture

  Scenario: Preparing for an unversioned content copies its stored document
    Given the previous release created the content "Legacy" in "en" of the app "40000000-0000-4000-8000-000000000001" with:
      """
      { "title": "Stored as written" }
      """
    When I POST "/api/apps/40000000-0000-4000-8000-000000000001/contents/{{legacy}}/versions/prepare" with:
      """
      { "schemaRevision": 1 }
      """
    Then the response status should be 200
    And the response should match:
      """
      { "basedOnVersionId": null, "data": { "title": "Stored as written" }, "ok": false }
      """

  Scenario: Prepare refuses an unknown revision or another content's version; contributors cannot prepare
    When I POST "/api/apps/40000000-0000-4000-8000-000000000001/contents/50000000-0000-4000-8000-000000000001/versions/prepare" with:
      """
      { "schemaRevision": 9 }
      """
    Then the response status should be 422
    And the error code should be "SCHEMA_REVISION_UNKNOWN"
    When I POST the English starter fixture as "Other" in "fr" to "/api/apps/40000000-0000-4000-8000-000000000001/contents"
    And I remember the response field "version.id" as "otherVersion"
    And I POST "/api/apps/40000000-0000-4000-8000-000000000001/contents/50000000-0000-4000-8000-000000000001/versions/prepare" with:
      """
      { "schemaRevision": 2, "fromVersionId": "{{otherVersion}}" }
      """
    Then the response status should be 422
    And the error code should be "CONTENT_VERSION_UNKNOWN"
    When I PATCH "/api/apps/40000000-0000-4000-8000-000000000001/contents/50000000-0000-4000-8000-000000000001" with the English starter fixture converted to the 3.0.0 change for schema revision 2 based on "{{otherVersion}}"
    Then the response status should be 422
    And the error code should be "CONTENT_VERSION_UNKNOWN"
    When I POST "/api/apps/40000000-0000-4000-8000-000000000001/contents/50000000-0000-4000-8000-000000000001/versions/prepare" with:
      """
      { "schemaRevision": 0 }
      """
    Then the response status should be 400
    Given I am signed in as a contributor
    When I POST "/api/apps/40000000-0000-4000-8000-000000000001/contents/50000000-0000-4000-8000-000000000001/versions/prepare" with:
      """
      { "schemaRevision": 2 }
      """
    Then the response status should be 403
    When I GET "/api/apps/40000000-0000-4000-8000-000000000001/contents/50000000-0000-4000-8000-000000000001/versions"
    Then the response status should be 200
