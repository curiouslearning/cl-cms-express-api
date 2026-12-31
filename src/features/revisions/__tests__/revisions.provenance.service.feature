Feature: Which Publish shipped a pack version, and what it was made from (Git Issue #58, R-66)

  Background:
    Given revision 1 shipped, in "en", the game "ftm" with the pack "e1", using "a b"
    And also the game "crw" with the pack "e1", using "b c"
    And also the game "sort" with the pack "e2", using ""

  Scenario: A version has the assets of the games that use it, and no other
    When the pack "e1" is asked for
    Then it should have shipped in "en" with the games "ftm, crw", made from the snapshot "s1" with "a b c"

  Scenario: Games that use no asset were made from no snapshot
    When the pack "e2" is asked for
    Then it should have shipped in "en" with the games "sort", made from no snapshot with ""

  Scenario: When one of its games was not recorded, the version's record says so
    Given what "crw" uses was not recorded
    When the pack "e1" is asked for
    Then it should have shipped in "en" with the games "ftm, crw", not recorded

  Scenario: A revision from before the provenance is not recorded
    Given the revision has no provenance
    When the pack "e1" is asked for
    Then it should have shipped in "en" with the games "ftm, crw", not recorded

  Scenario: A version nothing shipped
    When the pack "e9" is asked for
    Then no revision should be found
