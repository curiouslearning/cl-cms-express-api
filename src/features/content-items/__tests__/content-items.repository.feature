Feature: Content items repository contract
  Every ContentItemsRepository implementation (the mock and Postgres) behaves the same, starting from the fixtures.
  Fixture ids are written by their last two digits ("07" is c0000000-0000-4000-8000-000000000007).

  Background:
    Given a content items repository seeded with the fixtures

  Scenario: Items are listed newest first
    Then the items should be "13, 12, 06, 02, 11, 10, 05, 04, 03, 01, 09, 08, 07"

  Scenario Outline: Items are filtered by kind, status, engine and language
    Then the items filtered by <filter> should be "<items>"

    Examples:
      | filter                                   | items                  |
      | kind "lang" and status "production"      | 04, 03, 09             |
      | engine "crwp"                            | 13, 11, 10, 09, 08, 07 |
      | language "fr"                            | 06, 05                 |
      | kind "engine" and engine "ftm"           | 02, 01                 |
      | status "development" and language "sw"   | 13, 11                 |
      | language "xx"                            |                        |

  Scenario: Items created at the same moment keep their insertion order, also when one is replaced
    When I insert the item "t-later" created at "2026-10-13T01:02:03.456Z"
    And I insert the item "t-early" created at "2026-10-13T01:02:03.456Z"
    And I insert the item "t-later" created at "2026-10-13T01:02:03.456Z"
    Then the first items should be "t-later, t-early, 13"
    And the item "t-later" should be exactly what was inserted

  Scenario: Finding and updating an item
    Then the item "07" should be version 1 of "crwp" in "production"
    And the item "nope" should not exist
    When I promote the item "05" at "2026-10-13T01:02:03.456Z"
    Then the update should return the item "05" promoted at "2026-10-13T01:02:03.456Z"
    When I update the item "05" with nothing
    Then the update should return the item "05" promoted at "2026-10-13T01:02:03.456Z"
    When I promote the item "nope" at "2026-10-13T00:00:00.000Z"
    Then the update should return nothing

  Scenario: Deleting items by id counts each removed item once
    When I delete the items "05, 05, 06, nope"
    Then 2 items should have been deleted
    And the items filtered by language "fr" should be ""
    When I delete the items ""
    Then 0 items should have been deleted

  Scenario: Deleting unless pinned keeps the versions a manifest pins and names them, in one step (#121 review)
    Given the item "06" is pinned by a manifest
    When I delete the items "05, 05, 06, nope" unless pinned
    Then the items "05" should have been deleted and "06" kept as pinned
    And the item "05" should not exist
    And the item "06" should be version 2 of "ftm" in "development"
    When I delete the items "" unless pinned
    Then the items "" should have been deleted and "" kept as pinned

  Scenario: Versions continue from the highest existing version and are never handed out twice
    Then the next version of "lang" "ftm" "" "fr" should be 3
    And the next version of "lang" "ftm" "" "fr" should be 4
    And the next version of "core" "crwp" "the-cat" "" should be 2
    And the next version of "lang" "crwp" "new-book" "en" should be 1
    When I insert version 10 of "lang" "crwp" "new-book" "en"
    Then the next version of "lang" "crwp" "new-book" "en" should be 11

  Scenario: Simultaneous uploads of one item get consecutive versions
    When three uploads of "lang" "ftm" "" "sw" ask for a version at the same time
    Then they should get the versions 1, 2 and 3

  Scenario: Pack and icon statistics are stored as given, or empty (spec 028)
    When I insert the item "t-pack" created at "2026-11-18T10:00:00.000Z" with icon SHA-256 "9f86d081884c7d659a2feaa0c55ad015a3bf4f1b2b0b822cd15d6c15b0f00a08", pack bytes 3000000000, 1200 files and icon bytes 2048
    And I insert the item "t-none" created at "2026-11-18T10:00:01.000Z" without pack statistics
    Then the items "t-pack" and "t-none" should read back exactly as inserted

  Scenario: Updating an item records its pack values and keeps the rest (spec 034)
    Given I remember the item "04"
    When I record pack bytes 3000000000, 1200 files, icon bytes 2048 and icon SHA-256 "9f86d081884c7d659a2feaa0c55ad015a3bf4f1b2b0b822cd15d6c15b0f00a08" on the item "04"
    Then the update should return the item "04" with those pack values and every other value as remembered
    And reading the item "04" should give the same
