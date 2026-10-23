Feature: Outdated references per content version, and re-resolve (spec 017, contract §8.3.3, §9)
  Flags are computed on read for live content versions: a reference whose target changed, is gone or is of another
  language than the content, or a version whose snapshot is stale as a whole. The public document never changes by
  itself: an editor re-resolves one content at a time (a new content version).

  Seeded phonics: English graphemes a–z (10000000-0000-4000-8000-0000000000NN, NN = 01…26), each with one sound
  (30000000-…) and phoneme (20000000-…); "c" is 03.

  Background:
    Given I am signed in as an admin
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
            { "key": "sound", "node": { "type": "reference", "to": ["sound"] } }
          ] }
        }
      }
      """
    Then the response status should be 201
    And I remember the response field "id" as "refs"
    When I POST "/api/apps/{{refs}}/schema/versions" with:
      """
      {
        "baseRevision": 1,
        "definition": {
          "format": "cms-definition/1", "schemaVersion": "1.1.0",
          "root": { "type": "object", "fields": [
            { "key": "title", "required": true, "node": { "type": "string" } },
            { "key": "letter", "node": { "type": "reference", "to": ["grapheme"] } },
            { "key": "word", "node": { "type": "reference", "to": ["word"] } },
            { "key": "sound", "node": { "type": "reference", "to": ["sound"] } },
            { "key": "subtitle", "node": { "type": "string" } }
          ] }
        }
      }
      """
    Then the response status should be 201
    When I POST "/api/words" with:
      """
      { "languageCode": "en", "text": "cat", "segments": ["30000000-0000-4000-8000-000000000003", "30000000-0000-4000-8000-000000000001", "30000000-0000-4000-8000-000000000020"] }
      """
    And I remember the response field "id" as "cat"
    Given I am signed in as an editor
    When I POST "/api/apps/{{refs}}/contents" with:
      """
      { "name": "C words", "langCode": "en", "data": { "title": "t", "letter": { "type": "grapheme", "id": "10000000-0000-4000-8000-000000000003" }, "word": { "type": "word", "id": "{{cat}}" }, "sound": { "type": "sound", "id": "30000000-0000-4000-8000-000000000003" } } }
      """
    Then the response status should be 201
    And I remember the response field "id" as "content"
    And I remember the response field "version.id" as "v1"

  Scenario: A content just saved has no outdated reference
    When I GET "/api/apps/{{refs}}/contents/{{content}}"
    Then the response should match:
      """
      { "referencesOutdated": false, "outdatedReferences": [], "versions": [ { "referencesOutdated": false } ] }
      """

  Scenario: A grapheme's new text flags the references to it, to its sounds and to words using it; the public document is unchanged
    When I GET "/api/public/contents/{{content}}" without credentials
    And I remember the response body as "published"
    Given I am signed in as an admin
    When I PATCH "/api/graphemes/10000000-0000-4000-8000-000000000003" with:
      """
      { "text": "ch" }
      """
    Then the response status should be 200
    When I GET "/api/apps/{{refs}}/contents/{{content}}"
    Then the response field "referencesOutdated" should equal true
    And the response field "versions.0.referencesOutdated" should equal true
    And the response field "outdatedReferences" should equal [ { "path": "/letter", "type": "grapheme", "id": "10000000-0000-4000-8000-000000000003", "reason": "changed" }, { "path": "/sound", "type": "sound", "id": "30000000-0000-4000-8000-000000000003", "reason": "changed" }, { "path": "/word", "type": "word", "id": "{{cat}}", "reason": "changed" } ]
    When I GET "/api/apps/{{refs}}/contents"
    Then the response field "0.referencesOutdated" should equal true
    When I GET "/api/apps/{{refs}}/contents/{{content}}/versions/{{v1}}"
    Then the response field "referencesOutdated" should equal true
    And the response field "outdatedReferences" should be a list of 3 items
    When I GET "/api/public/contents/{{content}}" without credentials
    Then the response body should be exactly the remembered "published"

  Scenario: A phoneme relabel and changed word segments are changes
    Given I am signed in as an admin
    When I PATCH "/api/phonemes/20000000-0000-4000-8000-000000000003" with:
      """
      { "label": "/k/" }
      """
    And I GET "/api/apps/{{refs}}/contents/{{content}}"
    Then the response field "outdatedReferences" should be a list whose "path" values are "/letter, /sound, /word"
    When I PATCH "/api/phonemes/20000000-0000-4000-8000-000000000003" with:
      """
      { "label": "c" }
      """
    And I GET "/api/apps/{{refs}}/contents/{{content}}"
    Then the response field "referencesOutdated" should equal false
    When I PATCH "/api/words/{{cat}}" with:
      """
      { "segments": ["30000000-0000-4000-8000-000000000003", "30000000-0000-4000-8000-000000000001"] }
      """
    And I GET "/api/apps/{{refs}}/contents/{{content}}"
    Then the response field "outdatedReferences" should be a list whose "path" values are "/word"
    And the response field "outdatedReferences" should be a list whose "reason" values are "changed"

  Scenario: Deleting a referenced sound's audio or a grapheme's image is allowed and flags the references
    Given I am signed in as an admin
    When I PUT a "audio/mpeg" file to "/api/graphemes/10000000-0000-4000-8000-000000000004/sounds/30000000-0000-4000-8000-000000000004/audio"
    And I PUT a "image/png" file to "/api/graphemes/10000000-0000-4000-8000-000000000004/image"
    Given I am signed in as an editor
    When I POST "/api/apps/{{refs}}/contents" with:
      """
      { "name": "D", "langCode": "en", "data": { "title": "t", "letter": { "type": "grapheme", "id": "10000000-0000-4000-8000-000000000004" }, "sound": { "type": "sound", "id": "30000000-0000-4000-8000-000000000004" } } }
      """
    And I remember the response field "id" as "d"
    And I DELETE "/api/graphemes/10000000-0000-4000-8000-000000000004/sounds/30000000-0000-4000-8000-000000000004/audio"
    Then the response status should be 204
    When I GET "/api/apps/{{refs}}/contents/{{d}}"
    Then the response field "outdatedReferences" should be a list whose "path" values are "/letter, /sound"
    When I PATCH "/api/apps/{{refs}}/contents/{{d}}" with:
      """
      { "data": { "title": "t", "letter": { "type": "grapheme", "id": "10000000-0000-4000-8000-000000000004" } } }
      """
    And I DELETE "/api/graphemes/10000000-0000-4000-8000-000000000004/image"
    Then the response status should be 204
    When I GET "/api/apps/{{refs}}/contents/{{d}}"
    Then the response field "outdatedReferences" should equal [ { "path": "/letter", "type": "grapheme", "id": "10000000-0000-4000-8000-000000000004", "reason": "changed" } ]

  Scenario: A target deleted behind the guard is missing
    When I POST "/api/apps/{{refs}}/contents" with:
      """
      { "name": "Z", "langCode": "en", "data": { "title": "t", "letter": { "type": "grapheme", "id": "10000000-0000-4000-8000-000000000026" } } }
      """
    And I remember the response field "id" as "z"
    Given the grapheme "10000000-0000-4000-8000-000000000026" is deleted behind the guard
    When I GET "/api/apps/{{refs}}/contents/{{z}}"
    Then the response field "outdatedReferences" should equal [ { "path": "/letter", "type": "grapheme", "id": "10000000-0000-4000-8000-000000000026", "reason": "missing" } ]
    When I GET "/api/public/contents/{{z}}" without credentials
    Then the response status should be 200
    And the response field "letter.text" should equal "z"

  Scenario: Another live version keeps references in the content's old language: wrong-language
    When I PATCH "/api/apps/{{refs}}/contents/{{content}}" with:
      """
      { "langCode": "fr", "schemaRevision": 2, "data": { "title": "en français" } }
      """
    Then the response status should be 200
    And the response field "versions" should be a list whose "referencesOutdated" values are "true, false"
    When I GET "/api/apps/{{refs}}/contents/{{content}}?schemaRevision=1"
    Then the response field "outdatedReferences" should be a list whose "reason" values are "wrong-language, wrong-language, wrong-language"

  Scenario: The served version of a content the previous release edited is snapshot-stale
    Given the previous release edited the content "{{content}}" with:
      """
      { "title": "edited by the previous release", "letter": { "type": "grapheme", "id": "10000000-0000-4000-8000-000000000003" } }
      """
    When I GET "/api/apps/{{refs}}/contents"
    Then the response field "0.referencesOutdated" should equal true
    And the response field "0.previousReleaseEdit" should equal true
    When I GET "/api/apps/{{refs}}/contents/{{content}}"
    Then the response field "outdatedReferences" should be a list whose "reason" values are "snapshot-stale, snapshot-stale, snapshot-stale"

  Scenario: Superseded versions report nothing; a change of the public base flags nothing
    Given I am signed in as an admin
    When I PATCH "/api/graphemes/10000000-0000-4000-8000-000000000003" with:
      """
      { "text": "ch" }
      """
    Given I am signed in as an editor
    When I PATCH "/api/apps/{{refs}}/contents/{{content}}" with:
      """
      { "data": { "title": "again", "letter": { "type": "grapheme", "id": "10000000-0000-4000-8000-000000000003" } } }
      """
    And I GET "/api/apps/{{refs}}/contents/{{content}}/versions/{{v1}}"
    Then the response should match:
      """
      { "live": false, "referencesOutdated": false, "outdatedReferences": [] }
      """
    When I GET "/api/apps/{{refs}}/contents/{{content}}" with the headers:
      | name | value                |
      | Host | another.example.org  |
    Then the response field "referencesOutdated" should equal false
    And the response field "publicUrl" should match "^http://another\.example\.org/"

  # ── Re-resolve (contract §8.3.3) ─────────────────────────────────────────────────────────────────────────────

  Scenario: Re-resolving writes a new content version for the active revision with the same document, and clears the flag
    Given I am signed in as an admin
    When I PATCH "/api/graphemes/10000000-0000-4000-8000-000000000003" with:
      """
      { "text": "ch" }
      """
    Given I am signed in as an editor
    When I POST "/api/apps/{{refs}}/contents/{{content}}/resolve" with:
      """
      {}
      """
    Then the response status should be 200
    And the response should match:
      """
      { "referencesOutdated": false, "outdatedReferences": [], "updatedBy": "editor@curiouslearning.org",
        "version": { "source": "re-resolve", "schemaRevision": 1, "served": true } }
      """
    And the response field "version.basedOnVersionId" should equal "{{v1}}"
    And the response field "data.letter" should equal { "type": "grapheme", "id": "10000000-0000-4000-8000-000000000003" }
    When I GET "/api/public/contents/{{content}}" without credentials
    Then the response field "letter.text" should equal "ch"
    When I POST "/api/apps/{{refs}}/contents/{{content}}/resolve"
    Then the response status should be 200
    And the response field "version.source" should equal "re-resolve"

  Scenario: Re-resolving another revision leaves the public document; refusals
    When I PATCH "/api/apps/{{refs}}/contents/{{content}}" with:
      """
      { "schemaRevision": 2, "data": { "title": "t2", "letter": { "type": "grapheme", "id": "10000000-0000-4000-8000-000000000003" } } }
      """
    And I GET "/api/public/contents/{{content}}" without credentials
    And I remember the response body as "published"
    And I POST "/api/apps/{{refs}}/contents/{{content}}/resolve" with:
      """
      { "schemaRevision": 2 }
      """
    Then the response status should be 200
    And the response field "version.schemaRevision" should equal 2
    And the response field "version.source" should equal "re-resolve"
    When I GET "/api/public/contents/{{content}}" without credentials
    Then the response body should be exactly the remembered "published"
    When I POST "/api/apps/{{refs}}/contents/{{content}}/resolve" with:
      """
      { "schemaRevision": 7 }
      """
    Then the response status should be 422
    And the error code should be "SCHEMA_REVISION_UNKNOWN"
    When I POST "/api/apps/{{refs}}/contents" with:
      """
      { "name": "Only one", "langCode": "en", "data": { "title": "t" } }
      """
    And I remember the response field "id" as "one"
    And I POST "/api/apps/{{refs}}/contents/{{one}}/resolve" with:
      """
      { "schemaRevision": 2 }
      """
    Then the response status should be 409
    And the error code should be "CONTENT_VERSION_MISSING"
    And the response field "error.details" should equal { "schemaRevision": 2 }
    When I POST "/api/apps/{{refs}}/contents" with:
      """
      { "name": "Z", "langCode": "en", "data": { "title": "t", "letter": { "type": "grapheme", "id": "10000000-0000-4000-8000-000000000026" } } }
      """
    And I remember the response field "id" as "z"
    Given the grapheme "10000000-0000-4000-8000-000000000026" is deleted behind the guard
    When I POST "/api/apps/{{refs}}/contents/{{z}}/resolve" with:
      """
      {}
      """
    Then the response status should be 422
    And the error code should be "CONTENT_INVALID"
    And the response field "error.details.0.code" should equal "REFERENCE_NOT_FOUND"
    When I POST "/api/apps/{{refs}}/contents/50000000-0000-4000-8000-0000000000ff/resolve" with:
      """
      {}
      """
    Then the response status should be 404
    Given I am signed in as a contributor
    When I POST "/api/apps/{{refs}}/contents/{{content}}/resolve" with:
      """
      {}
      """
    Then the response status should be 403

  Scenario: Re-resolving a content the previous release edited adopts it instead
    Given the previous release edited the content "{{content}}" with:
      """
      { "title": "edited by the previous release", "letter": { "type": "grapheme", "id": "10000000-0000-4000-8000-000000000001" } }
      """
    When I POST "/api/apps/{{refs}}/contents/{{content}}/resolve" with:
      """
      {}
      """
    Then the response status should be 200
    And the response should match:
      """
      { "previousReleaseEdit": false, "referencesOutdated": false, "version": { "source": "adopted", "createdBy": "editor@curiouslearning.org" } }
      """
    When I GET "/api/public/contents/{{content}}" without credentials
    Then the response field "letter.text" should equal "a"
    And the response field "title" should equal "edited by the previous release"
