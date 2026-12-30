Feature: Review assignments through the API (Git Issue #62, R-65)
  The rules are in `review-assignments.service.feature`; this suite checks the HTTP wiring, who may call what, and that an
  answer shows in the library. Seed: grapheme "a" 10000000-…01 with sound 30000000-…01, the first letter of "en".

  Background:
    Given I am signed in as an editor
    When I PUT a "audio/mpeg" file of 1000 bytes to "/api/graphemes/10000000-0000-4000-8000-000000000001/sounds/30000000-0000-4000-8000-000000000001/audio"
    And I POST "/api/review-assignments" with:
      """
      { "language": "en", "selection": { "type": "grapheme", "from": 1, "to": 1 }, "checklist": "text-audio",
        "reviewerId": "b1000000-0000-4000-8000-000000000002", "dueOn": "2099-01-15" }
      """
    Then the response status should be 201
    And the response header "Location" should match "^/api/review-assignments/[0-9a-f-]{36}$"
    And I remember the response field "assignment.id" as "id"

  # T006

  Scenario: An editor assigns a review; it is read and listed, its creation on record
    Then the response should match:
      """
      { "leftOut": 0, "assignment": { "kind": "asset", "language": "en", "checklist": "text-audio", "dueOn": "2099-01-15", "state": "open",
        "reviewer": { "id": "b1000000-0000-4000-8000-000000000002", "email": "editor@curiouslearning.org", "canReview": true },
        "progress": { "items": 1, "done": 0, "problems": 0 }, "createdBy": "editor@curiouslearning.org" } }
      """
    And the audit log should hold one change "POST /api/review-assignments" whose records include "{{id}}"
    When I GET "/api/review-assignments/{{id}}"
    Then the response status should be 200
    And the response field "items" should be a list of 1 item
    And the response field "items.0.assetId" should equal "10000000-0000-4000-8000-000000000001"
    And the response field "items.0.text" should equal "a"
    And the response field "items.0.checks.0.subject" should equal "text"
    And the response field "items.0.checks.1.soundId" should equal "30000000-0000-4000-8000-000000000001"
    When I GET "/api/review-assignments?language=en&reviewer=me&state=open&limit=5"
    Then the response field "items" should be a list of 1 item
    And the response field "items.0.items" should be absent
    And the response field "total" should equal 1
    And the response field "limit" should equal 5
    Given I am signed in as an admin
    When I GET "/api/audit-log?recordType=review-assignment"
    Then the response field "total" should equal 1

  Scenario: A range counts in the order of the library's list by text, whatever changed last
    When I PATCH "/api/graphemes/10000000-0000-4000-8000-000000000004" with:
      """
      { "notes": "changed last" }
      """
    And I GET "/api/library/assets?language=en&type=grapheme&sort=text&limit=2&offset=1"
    And I remember the response field "items.0.id" as "second"
    And I remember the response field "items.1.id" as "third"
    And I POST "/api/review-assignments" with:
      """
      { "language": "en", "selection": { "type": "grapheme", "from": 2, "to": 3 }, "checklist": "text",
        "reviewerId": "b1000000-0000-4000-8000-000000000002", "dueOn": "2099-01-15" }
      """
    And I remember the response field "assignment.id" as "range"
    And I GET "/api/review-assignments/{{range}}"
    Then the response field "items" should be a list whose "text" values are "b, c"
    And the response field "items.0.assetId" should equal "{{second}}"
    And the response field "items.1.assetId" should equal "{{third}}"

  Scenario: A range of the assets in one review state holds only those
    When I send POST "/api/library/assets/10000000-0000-4000-8000-000000000003/reviews" with the body {"state":"problemFound","comment":"wrong"}
    Then the response status should be 201
    When I POST "/api/review-assignments" with:
      """
      { "language": "en", "selection": { "type": "grapheme", "review": "problemFound", "from": 1, "to": 10 }, "checklist": "text",
        "reviewerId": "b1000000-0000-4000-8000-000000000002", "dueOn": "2099-01-15" }
      """
    And I remember the response field "assignment.id" as "found"
    And I GET "/api/review-assignments/{{found}}"
    Then the response field "items" should be a list whose "text" values are "c"

  Scenario: A range of the assets that changed since their review holds what the library lists as such
    When I send POST "/api/library/assets/10000000-0000-4000-8000-000000000003/reviews" with the body {"state":"nativeReviewed"}
    And I send POST "/api/library/assets/10000000-0000-4000-8000-000000000002/reviews" with the body {"state":"nativeReviewed"}
    And I send PATCH "/api/graphemes/10000000-0000-4000-8000-000000000003" with the body {"text":"ç"}
    And I GET "/api/library/assets?language=en&type=grapheme&review=changed"
    Then the response field "items" should be a list whose "text" values are "ç"
    When I POST "/api/review-assignments" with:
      """
      { "language": "en", "selection": { "type": "grapheme", "review": "changed", "from": 1, "to": 10 }, "checklist": "text",
        "reviewerId": "b1000000-0000-4000-8000-000000000002", "dueOn": "2099-01-15" }
      """
    Then the response status should be 201
    When I remember the response field "assignment.id" as "changed"
    And I GET "/api/review-assignments/{{changed}}"
    Then the response field "items" should be a list whose "text" values are "ç"

  Scenario: Asked about its audio only, a word without a recording is left out
    When I send POST "/api/words" with the body {"languageCode":"en","text":"bat","segments":[]}
    And I remember the response field "id" as "bat"
    And I send POST "/api/words" with the body {"languageCode":"en","text":"bed","segments":[]}
    And I PUT a "audio/mpeg" file of 1000 bytes to "/api/words/{{bat}}/audio"
    And I POST "/api/review-assignments" with:
      """
      { "language": "en", "selection": { "type": "word", "from": 1, "to": 2 }, "checklist": "audio",
        "reviewerId": "b1000000-0000-4000-8000-000000000002", "dueOn": "2099-01-15" }
      """
    Then the response field "leftOut" should equal 1
    When I remember the response field "assignment.id" as "words"
    And I GET "/api/review-assignments/{{words}}"
    Then the response field "items" should be a list whose "text" values are "bat"
    And the response field "items.0.checks" should be a list of 1 item
    And the response field "items.0.checks.0.subject" should equal "recording"

  Scenario: An editor changes an assignment and cancels it
    When I PATCH "/api/review-assignments/{{id}}" with:
      """
      { "title": " First letter ", "reviewerId": "b1000000-0000-4000-8000-000000000001" }
      """
    Then the response status should be 200
    And the response field "title" should equal "First letter"
    And the response field "reviewer.email" should equal "admin@curiouslearning.org"
    When I PATCH "/api/review-assignments/{{id}}" with:
      """
      { "cancelled": true }
      """
    Then the response field "state" should equal "cancelled"
    When I PATCH "/api/review-assignments/{{id}}" with:
      """
      { "title": "Again" }
      """
    Then the response status should be 409
    And the error code should be "CONFLICT"

  Scenario: The people who can be assigned are the active admins and editors
    Given "admin@curiouslearning.org" is removed from the allowlist
    When I GET "/api/review-assignments/reviewers"
    Then the response status should be 200
    And the response list should have "email" values "editor@curiouslearning.org, second-admin@example.org"

  Scenario: A contributor reads without names and changes nothing
    Given I am signed in as a contributor
    When I GET "/api/review-assignments/{{id}}"
    Then the response status should be 200
    And the response field "reviewer" should equal null
    And the response field "createdBy" should equal null
    When I GET "/api/review-assignments"
    Then the response field "items.0.reviewer" should equal null
    When I GET "/api/review-assignments?reviewer=b1000000-0000-4000-8000-000000000002"
    Then the response status should be 403
    When I GET "/api/review-assignments?reviewer=me"
    Then the response status should be 200
    And the response field "total" should equal 0
    When I GET "/api/review-assignments/{{id}}/items/10000000-0000-4000-8000-000000000001"
    Then the response status should be 200
    When I GET "/api/review-assignments/reviewers"
    Then the response status should be 403
    When I send POST "/api/review-assignments" with the body {}
    Then the response status should be 403
    When I send PATCH "/api/review-assignments/{{id}}" with the body {}
    Then the response status should be 403

  Scenario: An editor's token assigns, but neither lists people, changes, nor answers
    Given I use a bearer "edit" token owned by "editor@curiouslearning.org"
    When I GET "/api/review-assignments/{{id}}"
    Then the response field "reviewer.email" should equal "editor@curiouslearning.org"
    When I POST "/api/review-assignments" with:
      """
      { "language": "en", "selection": { "type": "grapheme", "from": 2, "to": 3 }, "checklist": "text",
        "reviewerId": "b1000000-0000-4000-8000-000000000002", "dueOn": "2099-01-15" }
      """
    Then the response status should be 201
    When I GET "/api/review-assignments/reviewers"
    Then the response status should be 403
    When I send PATCH "/api/review-assignments/{{id}}" with the body {"title":"New"}
    Then the response status should be 403
    When I send PUT "/api/review-assignments/{{id}}/checks/{{id}}/answer" with the body {"verdict":"skipped","comment":"c"}
    Then the response status should be 403

  Scenario: An upload token reads without names and assigns nothing
    Given I use a bearer "upload" token owned by "editor@curiouslearning.org"
    When I GET "/api/review-assignments/{{id}}"
    Then the response status should be 200
    And the response field "reviewer" should equal null
    When I send POST "/api/review-assignments" with the body {}
    Then the response status should be 403

  Scenario Outline: A list that does not fit is refused
    When I GET "/api/review-assignments?<query>"
    Then the response status should be 400

    Examples:
      | query      |
      | limit=0    |
      | limit=201  |
      | offset=-1  |
      | state=late |
      | person=me  |

  # T007

  Scenario: An answer shows as the state of the asset and of the recording, and is found on record by both
    When I GET "/api/review-assignments/{{id}}"
    And I remember the response field "items.0.checks.0.id" as "text"
    And I remember the response field "items.0.checks.1.id" as "sound"
    And I GET "/api/review-assignments/{{id}}/items/10000000-0000-4000-8000-000000000001"
    Then the response status should be 200
    And the response field "text" should equal "a"
    And the response field "imageUrl" should equal null
    And the response field "recordings" should be a list of 1 item
    And I remember the response field "contentMarker" as "marker"
    And I remember the response field "recordings.0.audioVersionId" as "version"
    And the response field "recordings.0.fileUrl" should equal "/api/library/audio-versions/{{version}}/file"
    When I send PUT "/api/review-assignments/{{id}}/checks/{{text}}/answer" with the body {"verdict":"ok","contentMarker":"{{marker}}"}
    Then the response status should be 200
    And the response field "progress.done" should equal 0
    When I send PUT "/api/review-assignments/{{id}}/checks/{{sound}}/answer" with the body {"verdict":"problem","comment":" noisy ","contentMarker":"{{marker}}","audioVersionId":"{{version}}"}
    Then the response status should be 200
    And the response field "state" should equal "done"
    And the response field "progress" should equal { "items": 1, "done": 1, "problems": 1 }
    When I GET "/api/library/assets/10000000-0000-4000-8000-000000000001"
    Then the response field "review.state" should equal "nativeReviewed"
    When I GET "/api/library/assets/10000000-0000-4000-8000-000000000001/audio-versions"
    Then the response field "0.review.state" should equal "problemFound"
    When I GET "/api/library/assets/10000000-0000-4000-8000-000000000001/reviews"
    Then the response field "items.0.comment" should equal "noisy"
    And the response field "items.0.createdBy" should equal "editor@curiouslearning.org"
    And the response field "items.0.via" should equal "session"
    Given I am signed in as an admin
    When I GET "/api/audit-log?record={{version}}&recordType=review-assignment"
    Then the response field "total" should equal 1
    When I GET "/api/audit-log?record=10000000-0000-4000-8000-000000000001&recordType=review-assignment"
    Then the response field "total" should equal 2

  Scenario: An answer about content that changed is refused, and nothing is stored
    When I GET "/api/review-assignments/{{id}}/items/10000000-0000-4000-8000-000000000001"
    And I remember the response field "contentMarker" as "marker"
    And I remember the response field "checks.0.id" as "text"
    And I PATCH "/api/graphemes/10000000-0000-4000-8000-000000000001" with:
      """
      { "text": "á" }
      """
    And I send PUT "/api/review-assignments/{{id}}/checks/{{text}}/answer" with the body {"verdict":"ok","contentMarker":"{{marker}}"}
    Then the response status should be 409
    And the error code should be "REVIEW_CONTENT_CHANGED"
    When I GET "/api/library/assets/10000000-0000-4000-8000-000000000001/reviews"
    Then the response field "total" should equal 0
    When I GET "/api/review-assignments/{{id}}"
    Then the response field "items.0.checks.0.verdict" should equal null
    And the response field "items.0.text" should equal "á"

  Scenario: The same answer sent twice is in the history once, and again once the content changed
    When I GET "/api/review-assignments/{{id}}/items/10000000-0000-4000-8000-000000000001"
    And I remember the response field "contentMarker" as "marker"
    And I remember the response field "recordings.0.audioVersionId" as "version"
    And I remember the response field "checks.0.id" as "text"
    And I remember the response field "checks.1.id" as "sound"
    And I send PUT "/api/review-assignments/{{id}}/checks/{{text}}/answer" with the body {"verdict":"ok","contentMarker":"{{marker}}"}
    And I send PUT "/api/review-assignments/{{id}}/checks/{{text}}/answer" with the body {"verdict":"ok","contentMarker":"{{marker}}"}
    Then the response status should be 200
    When I send PUT "/api/review-assignments/{{id}}/checks/{{sound}}/answer" with the body {"verdict":"ok","contentMarker":"{{marker}}","audioVersionId":"{{version}}"}
    And I send PUT "/api/review-assignments/{{id}}/checks/{{sound}}/answer" with the body {"verdict":"ok","contentMarker":"{{marker}}","audioVersionId":"{{version}}"}
    Then the response status should be 200
    When I GET "/api/library/assets/10000000-0000-4000-8000-000000000001/reviews"
    Then the response field "total" should equal 2
    When I send PATCH "/api/graphemes/10000000-0000-4000-8000-000000000001" with the body {"text":"á"}
    And I GET "/api/review-assignments/{{id}}/items/10000000-0000-4000-8000-000000000001"
    And I remember the response field "contentMarker" as "marker"
    And I send PUT "/api/review-assignments/{{id}}/checks/{{text}}/answer" with the body {"verdict":"ok","contentMarker":"{{marker}}"}
    And I GET "/api/library/assets/10000000-0000-4000-8000-000000000001/reviews"
    Then the response field "total" should equal 3

  Scenario: An item says what changed since its review, and an answer about the content now takes that away
    When I GET "/api/review-assignments/{{id}}/items/10000000-0000-4000-8000-000000000001"
    Then the response field "changedSince" should equal false
    And the response field "recordings.0.changedSince" should equal false
    When I remember the response field "contentMarker" as "marker"
    And I remember the response field "recordings.0.audioVersionId" as "version"
    And I remember the response field "checks.0.id" as "text"
    And I remember the response field "checks.1.id" as "sound"
    And I send PUT "/api/review-assignments/{{id}}/checks/{{text}}/answer" with the body {"verdict":"ok","contentMarker":"{{marker}}"}
    And I send PUT "/api/review-assignments/{{id}}/checks/{{sound}}/answer" with the body {"verdict":"ok","contentMarker":"{{marker}}","audioVersionId":"{{version}}"}
    And I send PATCH "/api/graphemes/10000000-0000-4000-8000-000000000001" with the body {"text":"á"}
    And I GET "/api/review-assignments/{{id}}/items/10000000-0000-4000-8000-000000000001"
    Then the response field "changedSince" should equal true
    And the response field "recordings.0.changedSince" should equal true
    When I remember the response field "contentMarker" as "marker"
    And I send PUT "/api/review-assignments/{{id}}/checks/{{text}}/answer" with the body {"verdict":"ok","contentMarker":"{{marker}}"}
    And I GET "/api/review-assignments/{{id}}/items/10000000-0000-4000-8000-000000000001"
    Then the response field "changedSince" should equal false
    And the response field "recordings.0.changedSince" should equal true
    When I GET "/api/library/assets?language=en&type=grapheme&review=changed"
    Then the response field "total" should equal 0

  Scenario: A Skip about a recording the letter does not serve is refused, and is on record under no such recording
    When I GET "/api/review-assignments/{{id}}"
    And I remember the response field "items.0.checks.1.id" as "sound"
    When I send PUT "/api/review-assignments/{{id}}/checks/{{sound}}/answer" with the body {"verdict":"skipped","comment":"c","audioVersionId":"c0000000-0000-4000-8000-0000000000ff"}
    Then the response status should be 409
    And the error code should be "REVIEW_CONTENT_CHANGED"
    When I GET "/api/review-assignments/{{id}}"
    Then the response field "items.0.checks.1.verdict" should equal null
    Given I am signed in as an admin
    When I GET "/api/audit-log?record=c0000000-0000-4000-8000-0000000000ff"
    Then the response field "total" should equal 0

  Scenario: Editors read who answered, and a contributor does not
    When I GET "/api/review-assignments/{{id}}"
    And I remember the response field "items.0.checks.0.id" as "text"
    And I send PUT "/api/review-assignments/{{id}}/checks/{{text}}/answer" with the body {"verdict":"skipped","comment":"c"}
    And I GET "/api/review-assignments/{{id}}"
    Then the response field "items.0.checks.0.answeredBy" should equal "editor@curiouslearning.org"
    When I GET "/api/review-assignments/{{id}}/items/10000000-0000-4000-8000-000000000001"
    Then the response field "checks.0.answeredBy" should equal "editor@curiouslearning.org"
    Given I am signed in as a contributor
    When I GET "/api/review-assignments/{{id}}"
    Then the response field "items.0.checks.0.answeredBy" should equal null
    When I GET "/api/review-assignments/{{id}}/items/10000000-0000-4000-8000-000000000001"
    Then the response field "checks.0.answeredBy" should equal null

  Scenario: Another editor cannot answer for the reviewer
    When I GET "/api/review-assignments/{{id}}"
    And I remember the response field "items.0.checks.0.id" as "text"
    Given I am signed in as an admin
    When I send PUT "/api/review-assignments/{{id}}/checks/{{text}}/answer" with the body {"verdict":"skipped","comment":"c"}
    Then the response status should be 403

  Scenario: A deleted letter stays in the assignment and can only be skipped
    When I GET "/api/review-assignments/{{id}}"
    And I remember the response field "items.0.checks.0.id" as "text"
    And I DELETE "/api/graphemes/10000000-0000-4000-8000-000000000001"
    And I GET "/api/review-assignments/{{id}}/items/10000000-0000-4000-8000-000000000001"
    Then the response status should be 200
    And the response field "deleted" should equal true
    And the response field "text" should equal "a"
    And the response field "contentMarker" should equal null
    When I send PUT "/api/review-assignments/{{id}}/checks/{{text}}/answer" with the body {"verdict":"skipped","comment":"deleted"}
    Then the response status should be 200
