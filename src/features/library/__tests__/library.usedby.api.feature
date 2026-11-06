Feature: Library "used by" (spec 019, contract §2)
  Which apps use an asset: the apps whose live content versions reference the word, the grapheme or its sounds (a
  phoneme through its sounds). The list carries `usedByApps` and filters by `usedBy`; the detail groups app, contents
  and reference paths. Seed: English graphemes a-z (10000000-…NN) with phonemes (20000000-…NN) and sounds (30000000-…NN).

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
    When I POST "/api/apps/{{refs}}/contents" with:
      """
      { "name": "Levels", "langCode": "en", "data": { "letter": { "type": "grapheme", "id": "10000000-0000-4000-8000-000000000008" }, "word": { "type": "word", "id": "{{ed}}" } } }
      """
    Then the response status should be 201
    And I remember the response field "id" as "levels"
    When I POST "/api/apps/{{refs}}/contents" with:
      """
      { "name": "Sounds", "langCode": "en", "data": { "sound": { "type": "sound", "id": "30000000-0000-4000-8000-000000000009" } } }
      """
    Then the response status should be 201
    Given I am signed in as an editor

  Scenario: Items carry the apps that use them
    When I GET "/api/library/assets?language=en&type=word&q=ed"
    Then the response field "items.0.usedByApps" should equal [ { "appId": "{{refs}}", "appName": "Reference Game" } ]
    When I GET "/api/library/assets?language=en&type=word&q=be"
    Then the response field "items.0.usedByApps" should equal []
    When I GET "/api/library/assets?language=en&type=grapheme&q=h"
    Then the response field "items.0.usedByApps" should equal [ { "appId": "{{refs}}", "appName": "Reference Game" } ]
    When I GET "/api/library/assets?language=en&type=grapheme&q=i"
    Then the response field "items.0.usedByApps" should equal [ { "appId": "{{refs}}", "appName": "Reference Game" } ]
    When I GET "/api/library/assets?language=en&type=grapheme&q=a"
    Then the response field "items.0.usedByApps" should equal []

  Scenario: A phoneme is used through its sounds
    When I GET "/api/library/assets?language=en&type=phoneme&q=i"
    Then the response field "items.0.usedByApps" should equal [ { "appId": "{{refs}}", "appName": "Reference Game" } ]
    When I GET "/api/library/assets?language=en&type=phoneme&q=c"
    Then the response field "items.0.usedByApps" should equal []

  Scenario: The usedBy filter gives exact sets: any, none, or one app
    When I GET "/api/library/assets?language=en&type=word&usedBy=any"
    Then the response field "total" should equal 1
    And the response field "items.0.text" should equal "ed"
    When I GET "/api/library/assets?language=en&type=word&usedBy=none"
    Then the response field "total" should equal 1
    And the response field "items.0.text" should equal "be"
    When I GET "/api/library/assets?language=en&type=word&usedBy={{refs}}"
    Then the response field "total" should equal 1
    And the response field "items.0.text" should equal "ed"
    When I GET "/api/library/assets?language=en&type=grapheme&usedBy=any"
    Then the response field "total" should equal 2

  Scenario: An app id that is not an app is a 400 on usedBy; a malformed value too
    When I GET "/api/library/assets?language=en&type=word&usedBy=10000000-0000-4000-8000-0000000000ff"
    Then the response status should be 400
    And the error code should be "VALIDATION_ERROR"
    And the response field "error.details.0.path" should equal ["usedBy"]
    When I GET "/api/library/assets?language=en&type=word&usedBy=banana"
    Then the response status should be 400
    And the error code should be "VALIDATION_ERROR"

  Scenario: The detail groups app, contents and reference paths
    When I GET "/api/library/assets/{{ed}}"
    Then the response status should be 200
    And the response field "usedBy" should equal [ { "appId": "{{refs}}", "appName": "Reference Game", "contents": [ { "contentId": "{{levels}}", "contentName": "Levels", "langCode": "en", "active": true, "references": [ { "path": "/word", "type": "word", "id": "{{ed}}" } ] } ] } ]
    When I GET "/api/library/assets/10000000-0000-4000-8000-000000000008"
    Then the response field "usedBy.0.contents.0.references" should equal [ { "path": "/letter", "type": "grapheme", "id": "10000000-0000-4000-8000-000000000008" } ]
    When I GET "/api/library/assets/20000000-0000-4000-8000-000000000009"
    Then the response field "usedBy.0.contents.0.contentName" should equal "Sounds"
    And the response field "usedBy.0.contents.0.references" should equal [ { "path": "/sound", "type": "sound", "id": "30000000-0000-4000-8000-000000000009" } ]
    When I GET "/api/library/assets/{{be}}"
    Then the response field "usedBy" should equal []

  Scenario: Syllables and sentences are not used by anything yet
    When I POST "/api/syllables" with:
      """
      { "languageCode": "en", "text": "ba" }
      """
    And I remember the response field "id" as "ba"
    And I GET "/api/library/assets/{{ba}}"
    Then the response field "usedBy" should equal []
    And the response field "usedByApps" should equal []

  Scenario: The library usages of an asset equal the usages of its own route
    When I GET "/api/words/{{ed}}/usages"
    Then the response should be a list of 1 item
    And I remember the response field "0.contentVersionId" as "version"
    When I GET "/api/library/assets/{{ed}}/usages"
    Then the response status should be 200
    And the response should be a list of 1 item
    And the response field "0.contentVersionId" should equal "{{version}}"
    And the response field "0.appName" should equal "Reference Game"
    When I GET "/api/library/assets/{{be}}/usages"
    Then the response should be a list of 0 items
    When I GET "/api/library/assets/10000000-0000-4000-8000-0000000000ff/usages"
    Then the response status should be 404
    When I GET "/api/library/assets/not-a-uuid/usages"
    Then the response status should be 400
