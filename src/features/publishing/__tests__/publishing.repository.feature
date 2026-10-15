Feature: Publishing repository contract
  Every PublishingRepository implementation (the mock and Postgres) behaves the same: it keeps the publisher's
  delivery state and applies the same rules to rebuild and publish requests.

  Scenario Outline: The stored delivery state comes back exactly
    Given a publishing repository whose stored state is "<state>"
    Then the delivery state should equal "<state>"

    Examples:
      | state           |
      | the fixtures    |
      | never published |
      | rebuilding      |
      | publishing      |

  Scenario: With nothing stored, the state starts as the fixtures
    Given a publishing repository whose stored state is "nothing"
    Then the delivery state should equal "the fixtures"

  Scenario: An idle publisher rebuilds, then publishes, at once
    Given a publishing repository whose stored state is "the fixtures"
    When a "full" rebuild is requested at "2026-10-13T01:02:03.456Z" for "engine ftm uploaded"
    Then the rebuild should be "current" with request 4, completion 4, nothing scheduled and no pending reasons
    And the rebuild should have started and finished at "2026-10-13T01:02:03.456Z"
    And the rebuild result should have written 1 and skipped 41 of 42
    When a publish is requested at "2026-10-13T02:00:00.000Z"
    Then the publish should be "succeeded" representing revision 4 of 4
    And the publish result should have copied 1 and found 41 up to date of 42
    And the last publish should be at "2026-10-13T02:00:00.000Z"
    And the stored delivery state should match what the requests returned

  Scenario: A rebuild requested while one runs is coalesced into it
    Given a publishing repository whose stored state is "rebuilding"
    When a "targeted" rebuild is requested at "2026-10-13T01:00:00.000Z" for "manifest edited"
    And a "targeted" rebuild is requested at "2026-10-13T01:00:01.000Z" for "language added"
    Then the rebuild should be "running" with request 5, completion 3, something scheduled and the pending reasons "manifest edited, language added"
    And the stored delivery state should match what the requests returned

  Scenario: A publish requested while one runs only moves the intended revision
    Given a publishing repository whose stored state is "publishing"
    When a "full" rebuild is requested at "2026-10-13T01:00:00.000Z" for "content promoted"
    And a publish is requested at "2026-10-13T01:00:01.000Z"
    Then the publish should be "running" representing revision 3 of 4
    And the stored delivery state should match what the requests returned

  Scenario: Requests on a never published publisher
    Given a publishing repository whose stored state is "never published"
    When a publish is requested at "2026-10-13T01:00:00.000Z"
    Then the publish should be "succeeded" representing revision 0 of 0
    And the publish result should have copied 0 and found 0 up to date of 0
    And the stored delivery state should match what the requests returned
