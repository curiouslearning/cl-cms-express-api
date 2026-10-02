Feature: Publishing service
  Publishing status and job rules, independent of HTTP

  Scenario: Days since the last publish come from the clock
    Given the last publish was at "2026-09-20T17:00:00.000Z"
    And the clock reads "2026-09-30T16:59:00.000Z"
    When I read the publishing status
    Then it should be 9 days since the last publish

  Scenario: Nothing to report before the first publish
    Given nothing has ever been published
    When I read the change report
    Then the change report should be empty

  Scenario: Only one job of a kind runs at a time
    Given a "publish" job is running
    When I try to start a "publish" job
    Then a "ConflictError" should be raised
