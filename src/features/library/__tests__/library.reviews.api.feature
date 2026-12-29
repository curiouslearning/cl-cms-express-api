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
    And the response field "total" should equal 1
    And the response field "items.0.createdBy" should equal "editor@curiouslearning.org"
    Given I am not signed in
    And I am signed in as a contributor
    When I GET "/api/library/assets/10000000-0000-4000-8000-000000000001/reviews"
    Then the response field "items.0.state" should equal "problemFound"
    And the response field "items.0.createdBy" should equal null

  Scenario Outline: The history is read a page at a time, 50 entries unless asked otherwise
    When I send POST "/api/library/assets/10000000-0000-4000-8000-000000000001/reviews" with the body {"comment":"comment 1"}
    And I send POST "/api/library/assets/10000000-0000-4000-8000-000000000001/reviews" with the body {"comment":"comment 2"}
    And I send POST "/api/library/assets/10000000-0000-4000-8000-000000000001/reviews" with the body {"comment":"comment 3"}
    And I GET "/api/library/assets/10000000-0000-4000-8000-000000000001/reviews<query>"
    Then the response status should be 200
    And the response field "total" should equal 3
    And the response field "limit" should equal <limit>
    And the response field "offset" should equal <offset>
    And the response field "items" should be a list of <items> items
    And the response field "items.0.comment" should equal "<first>"

    Examples:
      | query             | limit | offset | items | first     |
      |                   | 50    | 0      | 3     | comment 3 |
      | ?limit=2&offset=1 | 2     | 1      | 2     | comment 2 |

  Scenario Outline: A page of the history that does not fit is refused
    When I GET "/api/library/assets/10000000-0000-4000-8000-000000000001/reviews?<query>"
    Then the response status should be 400

    Examples:
      | query     |
      | limit=0   |
      | limit=201 |
      | offset=-1 |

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
    And the response field "0.review" should equal { "state": "notReviewed", "reviewedAt": null, "changedSince": false }
    And the response field "1.review.state" should equal "nativeReviewed"
    And the response field "1.review" should equal { "state": "nativeReviewed", "reviewedAt": "{{when}}", "changedSince": false }
    When I PATCH "/api/graphemes/10000000-0000-4000-8000-000000000001" with:
      """
      { "text": "á" }
      """
    And I GET "/api/library/assets/10000000-0000-4000-8000-000000000001/audio-versions"
    Then the response field "0.review.changedSince" should equal false
    And the response field "1.review.changedSince" should equal true
    When I DELETE "/api/graphemes/10000000-0000-4000-8000-000000000001"
    And I GET "/api/library/assets/10000000-0000-4000-8000-000000000001/audio-versions"
    Then the response field "1.review.changedSince" should equal false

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

  Scenario: A letter and a word have changed since their review when what a learner sees or hears described did
    Given I POST "/api/words" with:
      """
      { "languageCode": "en", "text": "ab", "segments": ["30000000-0000-4000-8000-000000000001", "30000000-0000-4000-8000-000000000002"] }
      """
    And I remember the response field "id" as "word"
    And I POST "/api/library/assets/{{word}}/reviews" with:
      """
      { "state": "nativeReviewed" }
      """
    And I POST "/api/library/assets/10000000-0000-4000-8000-000000000001/reviews" with:
      """
      { "state": "nativeReviewed" }
      """
    # Tags, internal notes and recordings do not count.
    When I PATCH "/api/words/{{word}}" with:
      """
      { "tags": ["short"] }
      """
    And I PATCH "/api/graphemes/10000000-0000-4000-8000-000000000001" with:
      """
      { "notes": "for staff" }
      """
    And I PUT a "audio/mpeg" file of 1000 bytes to "/api/graphemes/10000000-0000-4000-8000-000000000001/sounds/30000000-0000-4000-8000-000000000001/audio"
    And I PUT a "audio/mpeg" file of 2000 bytes to "/api/graphemes/10000000-0000-4000-8000-000000000001/sounds/30000000-0000-4000-8000-000000000001/audio"
    And I PUT a "audio/mpeg" file of 1000 bytes to "/api/words/{{word}}/audio"
    And I GET "/api/library/assets/{{word}}"
    Then the response field "tags" should equal ["short"]
    And the response field "review.changedSince" should equal false
    When I GET "/api/library/assets/10000000-0000-4000-8000-000000000001"
    Then the response field "detail.notes" should equal "for staff"
    And the response field "review.changedSince" should equal false
    # The pronunciation is derived from the phonemes: an IPA edit marks the words and letters that show it, and no others.
    When I POST "/api/library/assets/10000000-0000-4000-8000-000000000003/reviews" with:
      """
      { "state": "nativeReviewed" }
      """
    And I PATCH "/api/phonemes/20000000-0000-4000-8000-000000000001" with:
      """
      { "ipa": "æ" }
      """
    And I GET "/api/library/assets/{{word}}"
    Then the response field "review.state" should equal "nativeReviewed"
    And the response field "review.changedSince" should equal true
    When I GET "/api/library/assets?language=en&type=grapheme&review=nativeReviewed"
    Then the response field "items.0.text" should equal "a"
    And the response field "items.0.review.changedSince" should equal true
    And the response field "items.1.text" should equal "c"
    And the response field "items.1.review.changedSince" should equal false
    When I GET "/api/library/assets?language=en&type=grapheme&review=changed"
    Then the response field "total" should equal 1
    And the response field "items.0.text" should equal "a"

  Scenario: A sound pointed at another phoneme marks its letter and the words that use it
    Given I POST "/api/words" with:
      """
      { "languageCode": "en", "text": "a", "segments": ["30000000-0000-4000-8000-000000000001"] }
      """
    And I remember the response field "id" as "word"
    And I POST "/api/library/assets/{{word}}/reviews" with:
      """
      { "state": "aiChecked" }
      """
    And I POST "/api/library/assets/10000000-0000-4000-8000-000000000001/reviews" with:
      """
      { "state": "aiChecked" }
      """
    When I PATCH "/api/graphemes/10000000-0000-4000-8000-000000000001/sounds/30000000-0000-4000-8000-000000000001" with:
      """
      { "phonemeId": "20000000-0000-4000-8000-000000000002" }
      """
    Then the response status should be 200
    When I GET "/api/library/assets/{{word}}"
    Then the response field "review.changedSince" should equal true
    When I GET "/api/library/assets/10000000-0000-4000-8000-000000000001"
    Then the response field "review.changedSince" should equal true

  Scenario: A phoneme's new label marks the phoneme, and the letters and words that show it only when it has no IPA
    Given I PATCH "/api/phonemes/20000000-0000-4000-8000-000000000001" with:
      """
      { "ipa": "æ" }
      """
    And I POST "/api/words" with:
      """
      { "languageCode": "en", "text": "a", "segments": ["30000000-0000-4000-8000-000000000001"] }
      """
    And I remember the response field "id" as "word"
    And I POST "/api/library/assets/{{word}}/reviews" with:
      """
      { "state": "nativeReviewed" }
      """
    And I POST "/api/library/assets/10000000-0000-4000-8000-000000000001/reviews" with:
      """
      { "state": "nativeReviewed" }
      """
    And I POST "/api/library/assets/20000000-0000-4000-8000-000000000001/reviews" with:
      """
      { "state": "nativeReviewed" }
      """
    When I PATCH "/api/phonemes/20000000-0000-4000-8000-000000000001" with:
      """
      { "label": "short a" }
      """
    Then the response status should be 200
    When I GET "/api/library/assets/20000000-0000-4000-8000-000000000001"
    Then the response field "review.changedSince" should equal true
    When I GET "/api/library/assets/10000000-0000-4000-8000-000000000001"
    Then the response field "review.changedSince" should equal false
    When I GET "/api/library/assets/{{word}}"
    Then the response field "review.changedSince" should equal false
    When I PATCH "/api/phonemes/20000000-0000-4000-8000-000000000001" with:
      """
      { "ipa": null }
      """
    And I GET "/api/library/assets/10000000-0000-4000-8000-000000000001"
    Then the response field "review.changedSince" should equal true

  Scenario: A replaced picture marks its letter, and a new review clears the mark
    Given I PUT a "image/png" file of 300 bytes to "/api/graphemes/10000000-0000-4000-8000-000000000001/image"
    And I POST "/api/library/assets/10000000-0000-4000-8000-000000000001/reviews" with:
      """
      { "state": "nativeReviewed" }
      """
    And I GET "/api/library/assets/10000000-0000-4000-8000-000000000001"
    Then the response field "review.changedSince" should equal false
    When I PUT a "image/png" file of 400 bytes to "/api/graphemes/10000000-0000-4000-8000-000000000001/image"
    And I GET "/api/library/assets/10000000-0000-4000-8000-000000000001"
    Then the response field "review.changedSince" should equal true
    When I POST "/api/library/assets/10000000-0000-4000-8000-000000000001/reviews" with:
      """
      { "state": "nativeReviewed" }
      """
    And I GET "/api/library/assets/10000000-0000-4000-8000-000000000001"
    Then the response field "review.changedSince" should equal false

  Scenario: A review names the content its writer read, and is refused when that changed meanwhile
    Given I PUT a "audio/mpeg" file of 1000 bytes to "/api/graphemes/10000000-0000-4000-8000-000000000001/sounds/30000000-0000-4000-8000-000000000001/audio"
    When I GET "/api/library/assets/10000000-0000-4000-8000-000000000001"
    And I remember the response field "contentMarker" as "read"
    And I GET "/api/library/assets/10000000-0000-4000-8000-000000000001/audio-versions"
    Then the response field "0.contentMarker" should equal "{{read}}"
    When I remember the response field "0.id" as "version"
    And I POST "/api/library/assets/10000000-0000-4000-8000-000000000001/reviews" with:
      """
      { "state": "nativeReviewed", "contentMarker": "{{read}}" }
      """
    Then the response status should be 201
    When I PATCH "/api/phonemes/20000000-0000-4000-8000-000000000001" with:
      """
      { "ipa": "æ" }
      """
    And I POST "/api/library/assets/10000000-0000-4000-8000-000000000001/reviews" with:
      """
      { "state": "nativeReviewed", "contentMarker": "{{read}}" }
      """
    Then the response status should be 409
    And the response field "error.code" should equal "REVIEW_CONTENT_CHANGED"
    When I POST "/api/library/audio-versions/{{version}}/reviews" with:
      """
      { "state": "nativeReviewed", "contentMarker": "{{read}}" }
      """
    Then the response status should be 409
    And the response field "error.code" should equal "REVIEW_CONTENT_CHANGED"
    # The marker is optional.
    When I POST "/api/library/audio-versions/{{version}}/reviews" with:
      """
      { "state": "aiChecked" }
      """
    Then the response status should be 201
    When I GET "/api/library/assets/10000000-0000-4000-8000-000000000001/reviews"
    Then the response field "total" should equal 2

  Scenario: A UI text and a deleted asset's recordings have no marker
    Given I POST "/api/ui-texts" with:
      """
      { "languageCode": "en", "uiKey": "common.ok", "text": "OK" }
      """
    And I remember the response field "id" as "text"
    When I GET "/api/library/assets/{{text}}"
    Then the response field "contentMarker" should equal null
    Given I POST "/api/words" with:
      """
      { "languageCode": "en", "text": "ab", "segments": [] }
      """
    And I remember the response field "id" as "word"
    And I PUT a "audio/mpeg" file of 1000 bytes to "/api/words/{{word}}/audio"
    And I DELETE "/api/words/{{word}}"
    When I GET "/api/library/assets/{{word}}/audio-versions"
    Then the response field "0.contentMarker" should equal null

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

  Scenario: A token does not set AI checked over a person's Native reviewed
    Given I POST "/api/library/assets/10000000-0000-4000-8000-000000000001/reviews" with:
      """
      { "state": "nativeReviewed" }
      """
    And I am not signed in
    And I use a bearer "edit" token owned by "editor@curiouslearning.org"
    When I POST "/api/library/assets/10000000-0000-4000-8000-000000000001/reviews" with:
      """
      { "state": "aiChecked" }
      """
    Then the response status should be 403
    When I GET "/api/library/assets/10000000-0000-4000-8000-000000000001/reviews"
    Then the response field "total" should equal 1

  Scenario: The history of a deleted asset can still be read, and an id the library never had is not found
    Given I POST "/api/words" with:
      """
      { "languageCode": "en", "text": "ab", "segments": [] }
      """
    And I remember the response field "id" as "word"
    And I POST "/api/library/assets/{{word}}/reviews" with:
      """
      { "state": "aiChecked" }
      """
    And I DELETE "/api/words/{{word}}"
    When I GET "/api/library/assets/{{word}}/reviews"
    Then the response status should be 200
    And the response field "items.0.state" should equal "aiChecked"
    When I GET "/api/library/assets/10000000-0000-4000-8000-0000000000ff/reviews"
    Then the response status should be 404
