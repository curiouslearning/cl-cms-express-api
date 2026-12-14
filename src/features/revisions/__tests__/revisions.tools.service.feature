Feature: revisions_get_status on a fake revisions service (spec 085 T007, QA findings)
  The branches the API scenarios cannot reach with the mock data: a failing preview, a running publish, publishers the
  CMS removed or never knew, and a language that is live but no longer in the CMS. The live revision 4 lists "en" and
  "old"; the preview changes "en" and drops "old" (deleted), with one problem in "en" and one in "fr".

  Background:
    Given the live revision 4 was published by "removed@example.org" and lists "en" with "ftm::en" and "old" with "ftm::old"
    And a publish 5 started by "editor@example.org" is running
    And the CMS has the user "editor@example.org" as "user", active, and "removed@example.org" as "contributor", removed
    And the CMS has the languages "en,fr"

  Scenario: A failing preview leaves the live part answered, with pendingError
    Given the preview fails with a 422 "V2_INVALID_FILE" "A generated file is not valid"
    When the tool is called with {}
    Then the answer "pending" is null
    And the answer "pendingError" is {"code":"V2_INVALID_FILE","message":"A generated file is not valid"}
    And the answer "live.number" is 4
    And the answer "languages" is [{"langCode":"en","live":{"revision":4,"appIds":["ftm::en"],"appIdsTotal":1,"appIdsTruncated":false},"pendingChange":null},{"langCode":"old","live":{"revision":4,"appIds":["ftm::old"],"appIdsTotal":1,"appIdsTruncated":false},"pendingChange":null}]

  Scenario: Any other preview failure is INTERNAL
    Given the preview fails unexpectedly
    When the tool is called with {}
    Then the call fails with "INTERNAL"

  Scenario: People are ids and roles: a removed publisher, a running starter; no email anywhere
    When the tool is called with {}
    Then the answer "live.publishedBy" is {"userId":"u-removed","role":"contributor","active":false}
    And the answer "running.startedBy" is {"userId":"u-editor","role":"user","active":true}
    And the answer "running.number" is 5
    And the answer has no "@" anywhere

  Scenario: A publisher the CMS does not know is null
    Given the live revision 4 was published by "system" and lists "en" with "ftm::en" and "old" with "ftm::old"
    When the tool is called with {}
    Then the answer "live.publishedBy" is null

  Scenario: One language narrows the languages, the changes and the problems
    When the tool is called with {"language":"en"}
    Then the answer "languages" is [{"langCode":"en","live":{"revision":4,"appIds":["ftm::en"],"appIdsTotal":1,"appIdsTruncated":false},"pendingChange":"changed"}]
    And every "langCode" in the answer "pending.changes" is "en"
    And every "langCode" in the answer "pending.problems" is "en"
    And the answer "pending.problems" has 1 item

  Scenario: A live language deleted from the CMS is answered by code; a code found nowhere is NOT_FOUND
    When the tool is called with {"language":"old"}
    Then the answer "languages" is [{"langCode":"old","live":{"revision":4,"appIds":["ftm::old"],"appIdsTotal":1,"appIdsTruncated":false},"pendingChange":"dropped"}]
    When the tool is called with {"language":"zz"}
    Then the call fails with "NOT_FOUND"
    And the failure message includes "languages_list"

  Scenario: The live revision's warnings are capped at maxItems, with their total (Git Issue #85 review of PR #102)
    Given the live revision has 3 warnings
    When the tool is called with {"maxItems":2}
    Then the answer "live.warnings" has 2 items
    And the answer "live.warningsTotal" is 3
    And the answer "live.warningsTruncated" is true
    When the tool is called with {}
    Then the answer "live.warnings" has 3 items
    And the answer "live.warningsTotal" is 3
    And the answer "live.warningsTruncated" is false
