Feature: Groups repository (Git Issue #65)
  Every implementation keeps this contract: the in-memory mock (npm test) and Postgres (npm run test:db).

  Background:
    Given a groups repository holding:
      | id  | code         | name            | status | manifests         |
      | g-1 | zebra        | Zebra pilot     | open   | sw: m-1, ha: m-2  |
      | g-2 | old-study    | A finished one  | closed | sw: m-1           |
      | g-3 | arm-b        | arm             | open   |                   |
      | g-4 | arm-a        | arm             | open   | sw: m-gone        |

  Scenario: Open groups come first, then by name, then as they were made
    Then all groups should be "g-3, g-4, g-1, g-2"
    And the groups of the status "closed" should be "g-2"
    And the groups listing "m-1" should be "g-1, g-2"
    And the groups of the status "open" listing "m-1" should be "g-1"
    And the groups listing "m-9" should be ""

  Scenario: A group is read with its manifests by language code
    Then the group "g-1" should have the code "zebra", the version 1 and the manifests "ha: m-2, sw: m-1"
    And there should be no group "g-9"

  Scenario: A new group has no manifests, and a code is taken by any group, closed ones too
    When I store the group "g-5" with the code "new-one"
    Then the group "g-5" should have the code "new-one", the version 1 and the manifests ""
    When I store the group "g-6" with the code "old-study"
    Then the code should be reported as taken
    And there should be no group "g-6"

  Scenario: A write replaces, adds and takes away manifests, and leaves the other languages' rows as they were
    When I write "g-1" at "2026-12-29T10:00:00.000Z" with the manifests "fr: m-5, ha: m-2, sw: m-4"
    Then the group "g-1" should have the code "zebra", the version 2 and the manifests "fr: m-5, ha: m-2, sw: m-4"
    And "g-1" should have been given "m-2" at "2026-12-28T10:00:00.000Z" and "m-4" at "2026-12-29T10:00:00.000Z"
    When I write "g-1" at "2026-12-29T11:00:00.000Z" with the manifests "ha: m-2"
    Then the group "g-1" should have the code "zebra", the version 3 and the manifests "ha: m-2"
    And the group "g-2" should have the code "old-study", the version 1 and the manifests "sw: m-1"

  Scenario: The id and the code are kept whatever a write says
    When I write "g-3" as the id "g-7" and the code "other"
    Then the group "g-3" should have the code "arm-b", the version 2 and the manifests ""
    And there should be no group "g-7"

  Scenario: A write that returns nothing, fails or names an unknown group stores nothing
    When I write "g-1" and return nothing
    Then the write should answer the version 1
    When I write "g-1" and fail
    Then the write should have failed with "no"
    And the group "g-1" should have the code "zebra", the version 1 and the manifests "ha: m-2, sw: m-1"
    When I write "g-9" and return nothing
    Then the write should answer no group

  Scenario: A manifest that is gone cannot be given; one the group already lists is not looked at again
    When I write "g-1" at "2026-12-29T10:00:00.000Z" with the manifests "ha: m-2, sw: m-gone", which is refused
    Then the write should have failed with "Manifest "m-gone" not found"
    And the group "g-1" should have the code "zebra", the version 1 and the manifests "ha: m-2, sw: m-1"
    When I write "g-4" at "2026-12-29T10:00:00.000Z" with the manifests "ha: m-4, sw: m-gone"
    Then the group "g-4" should have the code "arm-a", the version 2 and the manifests "ha: m-4, sw: m-gone"

  Scenario: Two writes of one group run one after the other
    When I write "g-3" twice at once, each adding one to the version
    Then the group "g-3" should have the code "arm-b", the version 3 and the manifests ""

  Scenario: A deleted language leaves every group, and no group's version changes
    When I take the language "sw" out of every group
    Then the groups that listed it should be "g-1, g-2, g-4"
    And the group "g-1" should have the code "zebra", the version 1 and the manifests "ha: m-2"
    And the group "g-2" should have the code "old-study", the version 1 and the manifests ""

  Scenario: What is read is a copy
    When I change the group "g-1" I read
    Then the group "g-1" should have the code "zebra", the version 1 and the manifests "ha: m-2, sw: m-1"
