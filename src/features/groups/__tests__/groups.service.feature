Feature: Groups: who gets which manifest (Git Issue #65)
  A group is a named audience with a permanent code. It lists at most one study, pilot or other manifest per language;
  for every other language its phones get the normal content. Nothing says who is in it.

  Background:
    Given the manifests:
      | id     | langCode | name           | purpose  | state       | version |
      | m-ha   | ha       | Hausa pilot    | pilot    | development | 7       |
      | m-ha2  | ha       | Hausa pilot 2  | pilot    | qa          | 1       |
      | m-sw   | sw       | Swahili study  | study    | production  | 3       |
      | l-sw   | sw       | Swahili        | language | production  | 9       |
    And "stephanie" made the group "g-1" named "Pilot schools, north" with the code "pilot-north" at 10:00

  Scenario: A new group is open, at version 1, with no manifests
    Then the group should be "pilot-north" named "Pilot schools, north", open, at version 1, made and changed by "stephanie" at 10:00
    And the group should list ""

  Scenario: A code that a group has is refused
    When "creesen" makes a group named "Another" with the code "pilot-north" at 11:00
    Then the change should be refused with 409 "GROUP_CODE_TAKEN"

  Scenario: Giving a manifest lists it under its language, in any state, and raises the version
    When "creesen" gives "m-ha" to "g-1" at 11:00
    Then the group should list "ha: m-ha (Hausa pilot, pilot, development, v7) by creesen at 11:00"
    And the group should be at version 2, changed by "creesen" at 11:00
    When "stephanie" gives "m-sw" to "g-1" at 12:00
    Then the group should list "ha: m-ha (Hausa pilot, pilot, development, v7) by creesen at 11:00; sw: m-sw (Swahili study, study, production, v3) by stephanie at 12:00"
    And the group should be at version 3, changed by "stephanie" at 12:00

  Scenario: A second manifest of a language replaces the first, and the answer names the one replaced
    Given "creesen" gave "m-ha" to "g-1" at 11:00
    When "stephanie" gives "m-ha2" to "g-1" at 12:00
    Then the group should list "ha: m-ha2 (Hausa pilot 2, pilot, qa, v1) by stephanie at 12:00"
    And the change should have replaced "m-ha"

  Scenario: Giving the manifest the group already has changes nothing
    Given "creesen" gave "m-ha" to "g-1" at 11:00
    When "stephanie" gives "m-ha" to "g-1" at 12:00
    Then nothing should have been stored
    And the group should be at version 2, changed by "creesen" at 11:00
    And the group should list "ha: m-ha (Hausa pilot, pilot, development, v7) by creesen at 11:00"

  Scenario: A language manifest is refused: a group gets normal content by listing nothing
    When "creesen" gives "l-sw" to "g-1" at 11:00
    Then the change should be refused with 422 "LANGUAGE_PURPOSE"
    And the stored group "g-1" should be at version 1

  Scenario: One manifest can be given to two groups, and the groups that list it are found by it
    Given "creesen" gave "m-ha" to "g-1" at 11:00
    And "stephanie" made the group "g-2" named "Comparison" with the code "compare" at 11:30
    When "creesen" gives "m-ha" to "g-2" at 12:00
    Then the groups that list "m-ha" should be "g-2, g-1"
    And every group should be "g-2, g-1"

  Scenario: Taking a manifest away removes its language
    Given "creesen" gave "m-ha" to "g-1" at 11:00
    When "stephanie" takes "m-ha" from "g-1" at 12:00
    Then the group should list ""
    And the group should be at version 3, changed by "stephanie" at 12:00
    When "stephanie" takes "m-ha" from "g-1" at 13:00
    Then the change should be refused with 404 "NOT_FOUND"

  Scenario: A group is renamed and described; the same name and description change nothing
    When "creesen" changes "g-1" at 11:00 to the name "North" and the description "Ten schools"
    Then the group should be at version 2, changed by "creesen" at 11:00
    And the group should be named "North" and described "Ten schools"
    When "stephanie" changes "g-1" at 12:00 to the name "North" and the description "Ten schools"
    Then nothing should have been stored
    And the group should be at version 2, changed by "creesen" at 11:00

  Scenario Outline: A change based on an older version is refused with the current one
    Given "creesen" gave "m-ha" to "g-1" at 11:00
    When "stephanie" <change> based on version 1
    Then the change should be refused with 409 "GROUP_CHANGED"
    And the refusal should give the version 2
    And the stored group "g-1" should be at version 2

    Examples:
      | change                    |
      | renames "g-1"             |
      | gives "m-sw" to "g-1"     |
      | takes "m-ha" from "g-1"   |

  Scenario: A closed group keeps its list and its code, and takes no change but reopening
    Given "creesen" gave "m-ha" to "g-1" at 11:00
    When "stephanie" closes "g-1" at 12:00
    Then the group should be closed at version 3
    And the group should list "ha: m-ha (Hausa pilot, pilot, development, v7) by creesen at 11:00"
    When "creesen" gives "m-sw" to "g-1" at 13:00
    Then the change should be refused with 409 "GROUP_CLOSED"
    When "creesen" takes "m-ha" from "g-1" at 13:00
    Then the change should be refused with 409 "GROUP_CLOSED"
    When "creesen" changes "g-1" at 13:00 to the name "North" and the description ""
    Then the change should be refused with 409 "GROUP_CLOSED"
    When "creesen" makes a group named "Another" with the code "pilot-north" at 13:00
    Then the change should be refused with 409 "GROUP_CODE_TAKEN"
    And the stored group "g-1" should be at version 3

  Scenario: Closing a closed group changes nothing; an older version is told before that it is closed
    Given "stephanie" closed "g-1" at 11:00
    When "creesen" closes "g-1" at 12:00
    Then nothing should have been stored
    And the group should be closed at version 2
    When "creesen" gives "m-ha" to "g-1" based on version 1
    Then the change should be refused with 409 "GROUP_CHANGED"

  Scenario: A group is reopened, and may be renamed with it
    Given "stephanie" closed "g-1" at 11:00
    When "creesen" reopens "g-1" at 12:00 with the name "North, second year"
    Then the group should be open at version 3
    And the group should be named "North, second year" and described ""
    When "creesen" gives "m-ha" to "g-1" at 13:00
    Then the group should be at version 4, changed by "creesen" at 13:00

  Scenario: The groups of one status
    Given "stephanie" made the group "g-2" named "Comparison" with the code "compare" at 11:00
    And "stephanie" closed "g-2" at 12:00
    Then the groups that are "open" should be "g-1"
    And the groups that are "closed" should be "g-2"
    And every group should be "g-1, g-2"

  Scenario: Unknown groups and manifests are not found
    When "creesen" gives "m-ha" to "g-9" at 11:00
    Then the change should be refused with 404 "NOT_FOUND"
    When "creesen" gives "m-9" to "g-1" at 11:00
    Then the change should be refused with 404 "NOT_FOUND"
    When "creesen" takes "m-ha" from "g-9" at 11:00
    Then the change should be refused with 404 "NOT_FOUND"
    When "creesen" changes "g-9" at 11:00 to the name "North" and the description ""
    Then the change should be refused with 404 "NOT_FOUND"
    And reading "g-9" should be refused with 404

  Scenario: A manifest that went with its language while the group was read is left out
    Given "creesen" gave "m-ha" to "g-1" at 11:00
    And the manifest "m-ha" is gone
    Then reading "g-1" should list ""

  Scenario Outline: A group code is 3 to 32 lower-case letters, digits and single inner hyphens
    Then the code "<code>" should be <answer>

    Examples:
      | code                              | answer   |
      | abc                               | accepted |
      | pilot-north-2                     | accepted |
      | abcdefghijklmnopqrstuvwxyz012345  | accepted |
      | ab                                | refused  |
      | abcdefghijklmnopqrstuvwxyz0123456 | refused  |
      | Pilot                             | refused  |
      | -pilot                            | refused  |
      | pilot-                            | refused  |
      | pilot--north                      | refused  |
      | pilot north                       | refused  |
