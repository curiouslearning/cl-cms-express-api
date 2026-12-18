Feature: The Home page summary (issue #111)
  One read of what needs attention: counts, rows, the publish card and the language readiness table. Every source is a
  fake here; the API scenarios read the real services.

  Background:
    Given the languages:
      | code | name    | status  |
      | sw   | Swahili | draft   |
      | en   | English | active  |
      | fr   | French  | active  |
      | old  | Old     | retired |
    And each language's library:
      | code | grapheme | missing | word | missing words | ui_text |
      | en   | 3        | 1       | 4    | 0             | 9       |
      | fr   | 2        | 2       | 1    | 1             | 9       |
      | sw   | 0        | 0       | 0    | 0             | 0       |
      | old  | 5        | 5       | 0    | 0             | 0       |
    And the UI text audit, with 10 English strings:
      | code | name    | missing | draft | outOfDate | approved |
      | fr   | French  | 2       | 1     | 0         | 7        |
      | sw   | Swahili | 0       | 3     | 0         | 7        |
    And the apps:
      | code | app       | state   | problems     | check           |
      | en   | ftm       | on      |              | complete        |
      | en   | crwp:cat  | on      | missing-icon |                 |
      | en   | gone      | removed |              |                 |
      | fr   | ftm       | on      |              | blocking        |
      | fr   | crwp:cat  | off     | missing-icon |                 |
      | sw   | ftm       | on      | missing-icon |                 |
      | sw   | crwp:dog  | on      |              | check-failed    |
      | old  | ftm       | on      |              | blocking        |

  Scenario: The counts at the top
    When the summary is read
    Then the languages should be counted as 1 draft, 2 active and 1 retired
    And 4 library items should be missing audio
    And 6 UI text strings should not be approved
    And 1 app should not be publishable

  Scenario: Apps that cannot be published: switched on, in an Active language, with a problem
    When the summary is read
    Then the apps with problems should be "en crwp:cat::en missing-icon"

  Scenario: Short checks: blocking or failed, in languages that are not retired
    When the summary is read
    Then the short checks should be "fr ftm::fr blocking, sw crwp:dog::sw check-failed"
    And the short check of "crwp:dog::sw" should say "Unknown game"

  Scenario: The UI text row lists languages with missing or out-of-date strings only
    When the summary is read
    Then the UI text row should be "fr French missing 2 out of date 0"

  Scenario: The readiness table: languages not retired, in code order
    When the summary is read
    Then the readiness table should list "en, fr, sw"
    And the readiness of "fr" should be:
      """
      {
        "code": "fr", "displayName": "French", "status": "active",
        "library": { "items": 3, "missingAudio": 3 },
        "uiText": { "total": 10, "approved": 7, "draft": 1, "missing": 2, "outOfDate": 0 },
        "apps": { "published": 0, "total": 2 },
        "checks": { "complete": 0, "warnings": 0, "blocking": 1, "noRequirements": 0, "checkFailed": 0 },
        "failed": []
      }
      """
    And the UI text of "en" should be null

  Scenario: One language at a time: the library reads and checks of two languages never overlap
    When the summary is read
    Then the readiness table should list "en, fr, sw"
    And no two languages should have been read at the same time

  Scenario: A language whose library summary fails is answered without its library; the rest stands
    Given the library summary of "fr" fails
    When the summary is read
    Then the readiness of "fr" should have no library and fail "library"
    And the readiness of "fr" should have 1 blocking check
    And 1 library items should be missing audio
    And an error should have been logged for "fr" and "library"
    And the readiness of "en" should fail nothing

  Scenario: A language whose checks fail counts its visible apps as failed checks and says so
    Given the checks of "sw" fail
    When the summary is read
    Then the readiness of "sw" should fail "checks"
    And the readiness of "sw" should have 1 failed check
    And the short checks should be "fr ftm::fr blocking, sw crwp:dog::sw check-failed"
    And the short check of "crwp:dog::sw" should say "The library check of this language could not run; the error is in the server log"
    And an error should have been logged for "sw" and "checks"

  Scenario: Nothing published yet: no live revision, the pending changes of a first Publish
    Given a Publish now would add "en" with 1 app
    When the summary is read
    Then the publish card should be:
      """
      {
        "live": null,
        "running": null,
        "pending": {
          "comparedTo": null, "summary": { "languageCount": 1, "appCount": 1 }, "anythingToPublish": true,
          "changes": [{ "langCode": "en", "change": "added", "reason": null, "apps": 1 }]
        },
        "pendingError": null
      }
      """

  Scenario: The live revision, its publisher and the apps it published; a running publish
    Given revision 3 was published by "editor@example.org" with the apps "en: ftm::en, crwp:cat::en; fr: ftm::fr"
    And revision 4 started by "admin@example.org" is running
    When the summary is read
    Then the publish card's live revision should be:
      """
      { "number": 3, "publishedAt": "2026-12-16T10:01:00.000Z", "publishedBy": "editor@example.org", "rollbackOf": null,
        "summary": { "languageCount": 2, "appCount": 3 } }
      """
    And the publish card's running publish should be:
      """
      { "number": 4, "startedBy": "admin@example.org", "startedAt": "2026-12-16T11:00:00.000Z" }
      """
    And the readiness of "en" should have 2 apps published of 2
    And the readiness of "fr" should have 1 app published of 2
    And the readiness of "sw" should have 0 apps published of 2

  Scenario: A preview that fails its file check still answers the rest
    Given the preview fails with the API error "V2_INVALID_FILE" "A generated file is not valid"
    When the summary is read
    Then the publish card's pending part should be null with the error "V2_INVALID_FILE" "A generated file is not valid"
    And 1 app should not be publishable

  Scenario: A server-side API error from the preview is not hidden either
    Given the preview fails with the API error 503 "STORAGE_UNAVAILABLE" "The content store cannot be reached"
    When the summary is read and fails
    Then the error should be the API error "STORAGE_UNAVAILABLE"

  Scenario: Any other preview failure is not hidden
    Given the preview fails with an unexpected error
    When the summary is read and fails
    Then the error should be the unexpected error

  Scenario: No languages
    Given there are no languages
    When the summary is read
    Then the languages should be counted as 0 draft, 0 active and 0 retired
    And 0 library items should be missing audio
    And 0 UI text strings should not be approved
    And 0 apps should not be publishable
    And the readiness table should list ""
    And the apps with problems should be ""
    And the short checks should be ""
    And the UI text row should be ""
    And the publish card should be:
      """
      {
        "live": null,
        "running": null,
        "pending": { "comparedTo": null, "summary": { "languageCount": 0, "appCount": 0 }, "anythingToPublish": false, "changes": [] },
        "pendingError": null
      }
      """
