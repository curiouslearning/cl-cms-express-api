Feature: Review states of assets and recordings through the API (Git Issue #40, R-61)
  The rules (who may set what, comments, history) are in `library.reviews.service.feature`; this suite checks the HTTP
  wiring. Seed: grapheme "a" 10000000-…01 with sound 30000000-…01.

  Background:
    Given I am signed in as an editor

  Scenario: An editor sets a state with a comment; the history shows it, and the audit entry names the asset
    When I POST "/api/library/assets/10000000-0000-4000-8000-000000000001/reviews" with:
      """
      { "state": "problemFound", "comment": " the picture is cut off " }
      """
    Then the response status should be 201
    And the response field "assetId" should equal "10000000-0000-4000-8000-000000000001"
    And the response field "audioVersionId" should equal null
    And the response field "state" should equal "problemFound"
    And the response field "comment" should equal "the picture is cut off"
    And the response field "via" should equal "session"
    And the response field "createdBy" should equal "editor@curiouslearning.org"
    And the audit log should hold one change "POST /api/library/assets/{id}/reviews" whose records include "10000000-0000-4000-8000-000000000001"
    When I GET "/api/library/assets/10000000-0000-4000-8000-000000000001/reviews"
    Then the response status should be 200
    And the response should be a list of 1 items
    And the response field "0.createdBy" should equal "editor@curiouslearning.org"
    Given I am not signed in
    And I am signed in as a contributor
    When I GET "/api/library/assets/10000000-0000-4000-8000-000000000001/reviews"
    Then the response field "0.state" should equal "problemFound"
    And the response field "0.createdBy" should equal null

  Scenario: A recording version is reviewed on its own route; the audit entry names the version and its asset
    When I PUT a "audio/mpeg" file of 1000 bytes to "/api/graphemes/10000000-0000-4000-8000-000000000001/sounds/30000000-0000-4000-8000-000000000001/audio"
    And I GET "/api/library/assets/10000000-0000-4000-8000-000000000001/audio-versions"
    And I remember the response field "0.id" as "version"
    And I POST "/api/library/audio-versions/{{version}}/reviews" with:
      """
      { "state": "nativeReviewed" }
      """
    Then the response status should be 201
    And the response field "audioVersionId" should equal "{{version}}"
    And the response field "comment" should equal null
    And the audit log should hold one change "POST /api/library/audio-versions/{versionId}/reviews" whose records include "{{version}}", "10000000-0000-4000-8000-000000000001"

  Scenario: A replaced recording keeps its state, and the new one starts at Not reviewed
    When I PUT a "audio/mpeg" file of 1000 bytes to "/api/graphemes/10000000-0000-4000-8000-000000000001/sounds/30000000-0000-4000-8000-000000000001/audio"
    And I GET "/api/library/assets/10000000-0000-4000-8000-000000000001/audio-versions"
    And I remember the response field "0.id" as "first"
    And I POST "/api/library/audio-versions/{{first}}/reviews" with:
      """
      { "state": "nativeReviewed" }
      """
    And I remember the response field "createdAt" as "when"
    And I PUT a "audio/mpeg" file of 2000 bytes to "/api/graphemes/10000000-0000-4000-8000-000000000001/sounds/30000000-0000-4000-8000-000000000001/audio"
    And I GET "/api/library/assets/10000000-0000-4000-8000-000000000001/audio-versions"
    Then the response field "0.version" should equal 2
    And the response field "0.review" should equal { "state": "notReviewed", "reviewedAt": null }
    And the response field "1.review.state" should equal "nativeReviewed"
    And the response field "1.review.reviewedAt" should equal "{{when}}"

  Scenario: The list and the detail carry the state, and the list filters by it, with the other filters
    When I POST "/api/library/assets/10000000-0000-4000-8000-000000000001/reviews" with:
      """
      { "state": "nativeReviewed" }
      """
    And I remember the response field "createdAt" as "when"
    And I GET "/api/library/assets?language=en&type=grapheme&review=nativeReviewed"
    Then the response field "total" should equal 1
    And the response field "items.0.id" should equal "10000000-0000-4000-8000-000000000001"
    And the response field "items.0.review" should equal { "state": "nativeReviewed", "reviewedAt": "{{when}}", "changedSince": false }
    When I GET "/api/library/assets?language=en&type=grapheme&review=notReviewed"
    Then the response field "total" should equal 25
    And the response field "items.0.review" should equal { "state": "notReviewed", "reviewedAt": null, "changedSince": false }
    When I GET "/api/library/assets?language=en&type=grapheme&review=notReviewed&q=a"
    Then the response field "total" should equal 0
    When I GET "/api/library/assets?language=en&type=grapheme&review=approved"
    Then the response status should be 400
    When I PATCH "/api/graphemes/10000000-0000-4000-8000-000000000001" with:
      """
      { "notes": "changed" }
      """
    And I GET "/api/library/assets/10000000-0000-4000-8000-000000000001"
    Then the response field "review.state" should equal "nativeReviewed"
    And the response field "review.changedSince" should equal true

  Scenario: A UI text has no review state, and a state lists none
    When I POST "/api/ui-texts" with:
      """
      { "languageCode": "en", "uiKey": "common.ok", "text": "OK" }
      """
    And I GET "/api/library/assets?language=en&type=ui_text"
    Then the response field "items.0.review" should equal null
    When I GET "/api/library/assets?language=en&type=ui_text&review=notReviewed"
    Then the response field "total" should equal 0

  Scenario Outline: A body or an id that does not fit is refused
    When I POST "<url>" with:
      """
      <body>
      """
    Then the response status should be <status>

    Examples:
      | url                                                                   | body                                         | status |
      | /api/library/assets/10000000-0000-4000-8000-000000000001/reviews      | { "state": "approved" }                      | 400    |
      | /api/library/assets/10000000-0000-4000-8000-000000000001/reviews      | { "state": "aiChecked", "by": "someone" }    | 400    |
      | /api/library/assets/10000000-0000-4000-8000-000000000001/reviews      | { "state": "problemFound", "comment": "  " }  | 400    |
      | /api/library/assets/10000000-0000-4000-8000-0000000000ff/reviews      | { "state": "aiChecked" }                     | 404    |
      | /api/library/audio-versions/10000000-0000-4000-8000-0000000000ff/reviews | { "state": "aiChecked" }                  | 404    |

  Scenario: A comment has at most 500 characters
    When I POST "/api/library/assets/10000000-0000-4000-8000-000000000001/reviews" with a comment of 500 characters
    Then the response status should be 201
    When I POST "/api/library/assets/10000000-0000-4000-8000-000000000001/reviews" with a comment of 501 characters
    Then the response status should be 400

  Scenario: A contributor sets no state and writes no comment
    Given I am not signed in
    And I am signed in as a contributor
    When I POST "/api/library/assets/10000000-0000-4000-8000-000000000001/reviews" with:
      """
      { "comment": "hello" }
      """
    Then the response status should be 403
    When I POST "/api/library/audio-versions/10000000-0000-4000-8000-0000000000ff/reviews" with:
      """
      { "state": "aiChecked" }
      """
    Then the response status should be 403

  Scenario: A token sets AI checked in its owner's name, and nothing else
    Given I am not signed in
    And I use a bearer "edit" token owned by "editor@curiouslearning.org"
    When I POST "/api/library/assets/10000000-0000-4000-8000-000000000001/reviews" with:
      """
      { "state": "nativeReviewed" }
      """
    Then the response status should be 403
    When I POST "/api/library/assets/10000000-0000-4000-8000-000000000001/reviews" with:
      """
      { "state": "aiChecked" }
      """
    Then the response status should be 201
    And the response field "via" should equal "bearer"
    And the response field "createdBy" should equal "editor@curiouslearning.org"
