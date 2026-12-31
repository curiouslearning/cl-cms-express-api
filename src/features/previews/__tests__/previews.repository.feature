Feature: Previews repository contract
  Every PreviewsRepository implementation (the mock and Postgres) behaves the same. A preview capability is found
  until it expires; an expired one is removed when it is looked up, and every expired one when a preview is stored.

  Background:
    Given an empty previews repository
    And the preview "tok-1" for item "c0000000-0000-4000-8000-000000000003" expiring at "2026-10-13T01:00:00.000Z"

  Scenario: A preview is found exactly as stored until it expires
    When I look up "tok-1" at "2026-10-13T00:59:59.999Z"
    Then I should get the preview exactly as stored
    When I look up "tok-2" at "2026-10-13T00:00:00.000Z"
    Then I should get nothing

  Scenario: An expired preview is not found, and is gone afterwards
    When I look up "tok-1" at "2026-10-13T01:00:00.000Z"
    Then I should get nothing
    When I look up "tok-1" at "2026-10-13T00:30:00.000Z"
    Then I should get nothing

  Scenario: Storing an existing token replaces that preview
    When the preview "tok-1" is stored again for item "c0000000-0000-4000-8000-000000000012" expiring at "2026-10-13T02:00:00.000Z"
    When I look up "tok-1" at "2026-10-13T01:30:00.000Z"
    Then I should get the preview exactly as stored

  Scenario: A draft preview (Git Issue #57) keeps its document's id and its kind
    When the draft preview "tok-3" for the document "50000000-0000-4000-8000-000000000001" expiring at "2026-10-13T01:00:00.000Z" is stored
    When I look up "tok-3" at "2026-10-13T00:30:00.000Z"
    Then I should get the preview exactly as stored

  Scenario: Storing a preview removes every expired one, and no other (Git Issue #57)
    Given a preview "tok-old" that ended at "2026-10-13T00:00:00.123Z" and a preview "tok-live" that ends at "2026-10-13T00:00:00.124Z"
    When the preview "tok-new" is stored at "2026-10-13T00:00:00.123Z"
    Then the previews still held should be "tok-1, tok-live, tok-new"
