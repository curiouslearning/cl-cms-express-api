Feature: Publishing service
  Delivery status and request rules, independent of HTTP

  Scenario: Days since the last publish come from the clock
    Given the last publish was at "2026-09-20T17:00:00.000Z"
    And the clock reads "2026-09-30T16:59:00.000Z"
    When I read the delivery status
    Then it should be 9 days since the last publish

  Scenario: A rebuild moves the CMS revision ahead of the published one
    Given the CMS and public buckets are both at revision 3
    When a rebuild is scheduled because "item promoted"
    And I read the delivery status
    Then the rebuild should be at revision 4
    And the publish state should be "pending"

  Scenario: Publishing catches the public bucket up
    Given the CMS and public buckets are both at revision 3
    When a rebuild is scheduled because "item promoted"
    And "editor@example.org" requests a publish
    And I read the delivery status
    Then the publish state should be "succeeded"
    And the public bucket should represent revision 4

  Scenario: A rebuild request during a running rebuild is coalesced
    Given a rebuild is running
    When a rebuild is scheduled because "language created"
    And I read the delivery status
    Then the rebuild should be scheduled with the reason "language created"
    And the rebuild state should be "running"

  Scenario: A publish request during a running publish is accepted
    Given a publish is running
    When "editor@example.org" requests a publish
    And I read the delivery status
    Then the publish state should be "running"

  Scenario: Nothing to report before the first publish
    Given nothing has ever been published
    When I read the change report
    Then the change report should be empty
    When I read the delivery status
    Then the publish state should be "idle"
    And it should be no days since the last publish
