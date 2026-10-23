Feature: Referenced graphemes, sounds and words: delete guards and usages (spec 017, contract §8.5)
  A grapheme, sound or word referenced by a live content version (the newest of its content for one schema version,
  active or not) cannot be deleted (409 REFERENCED with the number of distinct contents); "where used" lists one
  usage per live content version. Deleting audio or an image stays allowed.

  Seeded English graphemes a–z (10000000-0000-4000-8000-0000000000NN), each with one sound (30000000-…); "d" is 04,
  "e" is 05.

  Background:
    Given I am signed in as an admin
    When I POST "/api/apps" with:
      """
      {
        "name": "Reference Game", "url": "https://refs.example.org/",
        "definition": {
          "format": "cms-definition/1", "schemaVersion": "1.0.0",
          "root": { "type": "object", "fields": [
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
      { "baseRevision": 1, "definition": { "format": "cms-definition/1", "schemaVersion": "2.0.0", "root": { "type": "object", "fields": [
        { "key": "letter", "node": { "type": "reference", "to": ["grapheme"] } }, { "key": "sound", "node": { "type": "reference", "to": ["sound"] } } ] } } }
      """
    Then the response status should be 201
    When I POST "/api/words" with:
      """
      { "languageCode": "en", "text": "ed", "segments": ["30000000-0000-4000-8000-000000000005", "30000000-0000-4000-8000-000000000004"] }
      """
    And I remember the response field "id" as "ed"
    When I POST "/api/words" with:
      """
      { "languageCode": "en", "text": "be", "segments": ["30000000-0000-4000-8000-000000000002", "30000000-0000-4000-8000-000000000005"] }
      """
    And I remember the response field "id" as "be"
    Given I am signed in as an editor

  Scenario: A referenced grapheme cannot be deleted; the count is of distinct contents
    When I POST "/api/apps/{{refs}}/contents" with:
      """
      { "name": "One", "langCode": "en", "data": { "letter": { "type": "grapheme", "id": "10000000-0000-4000-8000-000000000008" } } }
      """
    And I POST "/api/apps/{{refs}}/contents" with:
      """
      { "name": "Two", "langCode": "en", "data": { "letter": { "type": "grapheme", "id": "10000000-0000-4000-8000-000000000008" }, "sound": { "type": "sound", "id": "30000000-0000-4000-8000-000000000008" } } }
      """
    And I DELETE "/api/graphemes/10000000-0000-4000-8000-000000000008"
    Then the response status should be 409
    And the error code should be "REFERENCED"
    And the response field "error.details" should equal { "contentCount": 2 }
    When I GET "/api/graphemes/10000000-0000-4000-8000-000000000008"
    Then the response status should be 200

  Scenario: A grapheme whose sound is referenced, a referenced sound and the sound of a referenced grapheme cannot be deleted
    When I POST "/api/apps/{{refs}}/contents" with:
      """
      { "name": "Sound", "langCode": "en", "data": { "sound": { "type": "sound", "id": "30000000-0000-4000-8000-000000000008" } } }
      """
    And I DELETE "/api/graphemes/10000000-0000-4000-8000-000000000008"
    Then the response status should be 409
    And the error code should be "REFERENCED"
    When I DELETE "/api/graphemes/10000000-0000-4000-8000-000000000008/sounds/30000000-0000-4000-8000-000000000008"
    Then the response status should be 409
    When I POST "/api/apps/{{refs}}/contents" with:
      """
      { "name": "Letter", "langCode": "en", "data": { "letter": { "type": "grapheme", "id": "10000000-0000-4000-8000-000000000009" } } }
      """
    And I DELETE "/api/graphemes/10000000-0000-4000-8000-000000000009/sounds/30000000-0000-4000-8000-000000000009"
    Then the response status should be 409
    And the response field "error.details" should equal { "contentCount": 1 }

  Scenario: A referenced word cannot be deleted
    When I POST "/api/apps/{{refs}}/contents" with:
      """
      { "name": "Word", "langCode": "en", "data": { "word": { "type": "word", "id": "{{ed}}" } } }
      """
    And I DELETE "/api/words/{{ed}}"
    Then the response status should be 409
    And the error code should be "REFERENCED"
    When I DELETE "/api/words/{{be}}"
    Then the response status should be 204

  Scenario: A reference in a live version of a not active schema version blocks too; once no live version holds it, the delete goes through
    When I POST "/api/apps/{{refs}}/contents" with:
      """
      { "name": "Ahead", "langCode": "en", "schemaRevision": 2, "data": { "letter": { "type": "grapheme", "id": "10000000-0000-4000-8000-000000000008" } } }
      """
    And I remember the response field "id" as "ahead"
    And I DELETE "/api/graphemes/10000000-0000-4000-8000-000000000008"
    Then the response status should be 409
    When I PATCH "/api/apps/{{refs}}/contents/{{ahead}}" with:
      """
      { "schemaRevision": 2, "data": { "letter": { "type": "grapheme", "id": "10000000-0000-4000-8000-000000000009" } } }
      """
    Then the response status should be 200
    When I DELETE "/api/graphemes/10000000-0000-4000-8000-000000000008"
    Then the response status should be 204
    When I GET "/api/apps/{{refs}}/contents/{{ahead}}/versions"
    Then the response should be a list of 2 items

  Scenario: Usages list one item per live content version, with its schema version and whether it is active
    When I POST "/api/apps/{{refs}}/contents" with:
      """
      { "name": "Both", "langCode": "en", "data": { "letter": { "type": "grapheme", "id": "10000000-0000-4000-8000-000000000004" }, "sound": { "type": "sound", "id": "30000000-0000-4000-8000-000000000004" }, "word": { "type": "word", "id": "{{ed}}" } } }
      """
    And I remember the response field "id" as "both"
    And I remember the response field "version.id" as "bothV1"
    And I PATCH "/api/apps/{{refs}}/contents/{{both}}" with:
      """
      { "schemaRevision": 2, "data": { "sound": { "type": "sound", "id": "30000000-0000-4000-8000-000000000004" } } }
      """
    And I remember the response field "version.id" as "bothV2"
    And I GET "/api/graphemes/10000000-0000-4000-8000-000000000004/usages"
    Then the response status should be 200
    And the response should be a list of 2 items
    And the response list should have "schemaRevision" values "1, 2"
    And the response list should have "active" values "true, false"
    And the response list should have "schemaVersion" values "1.0.0, 2.0.0"
    And the response field "0.contentVersionId" should equal "{{bothV1}}"
    And the response field "0.references" should equal [ { "path": "/letter", "type": "grapheme", "id": "10000000-0000-4000-8000-000000000004" }, { "path": "/sound", "type": "sound", "id": "30000000-0000-4000-8000-000000000004" } ]
    And the response field "1.contentVersionId" should equal "{{bothV2}}"
    And the response field "1.references" should equal [ { "path": "/sound", "type": "sound", "id": "30000000-0000-4000-8000-000000000004" } ]
    And the response field "0.appName" should equal "Reference Game"
    And the response field "0.contentName" should equal "Both"
    And the response field "0.langCode" should equal "en"
    When I GET "/api/graphemes/10000000-0000-4000-8000-000000000004/sounds/30000000-0000-4000-8000-000000000004/usages"
    Then the response should be a list of 2 items
    When I GET "/api/words/{{ed}}/usages"
    Then the response should be a list of 1 item
    And the response field "0.references" should equal [ { "path": "/word", "type": "word", "id": "{{ed}}" } ]
    When I GET "/api/words/{{be}}/usages"
    Then the response should be exactly:
      """
      []
      """

  Scenario: Usages of unknown items are 404, of malformed ids 400; a sound is looked up under its own grapheme
    When I GET "/api/graphemes/10000000-0000-4000-8000-0000000000ff/usages"
    Then the response status should be 404
    When I GET "/api/graphemes/10000000-0000-4000-8000-000000000004/sounds/30000000-0000-4000-8000-000000000005/usages"
    Then the response status should be 404
    When I GET "/api/words/40000000-0000-4000-8000-0000000000ff/usages"
    Then the response status should be 404
    When I GET "/api/words/nope/usages"
    Then the response status should be 400
    When I GET "/api/graphemes/nope/usages"
    Then the response status should be 400
    Given I am not signed in
    When I GET "/api/words/{{ed}}/usages"
    Then the response status should be 401

  Scenario: Deleting a referenced sound's or word's audio, or a referenced grapheme's image, stays allowed
    Given I am signed in as an admin
    When I PUT a "audio/mpeg" file to "/api/graphemes/10000000-0000-4000-8000-000000000004/sounds/30000000-0000-4000-8000-000000000004/audio"
    And I PUT a "audio/mpeg" file to "/api/words/{{ed}}/audio"
    And I PUT a "image/png" file to "/api/graphemes/10000000-0000-4000-8000-000000000004/image"
    Given I am signed in as an editor
    When I POST "/api/apps/{{refs}}/contents" with:
      """
      { "name": "Media", "langCode": "en", "data": { "letter": { "type": "grapheme", "id": "10000000-0000-4000-8000-000000000004" }, "sound": { "type": "sound", "id": "30000000-0000-4000-8000-000000000004" }, "word": { "type": "word", "id": "{{ed}}" } } }
      """
    And I DELETE "/api/graphemes/10000000-0000-4000-8000-000000000004/sounds/30000000-0000-4000-8000-000000000004/audio"
    Then the response status should be 204
    When I DELETE "/api/words/{{ed}}/audio"
    Then the response status should be 204
    When I DELETE "/api/graphemes/10000000-0000-4000-8000-000000000004/image"
    Then the response status should be 204
