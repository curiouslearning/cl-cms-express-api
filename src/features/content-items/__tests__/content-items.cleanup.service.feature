Feature: Which versions the clean-up removes (spec 035, CLT-213 AC13, FR-013, FR-014)
  The service over a mock repository holding one language pack slot ("ftm" in "fr"), fake revision references, a
  memory content store and the pending pack deletions. Versions are development unless the table says otherwise.

  Scenario: The newest 2 versions of a slot stay; older ones go with their public files
    Given the "ftm" "fr" language pack versions:
      | id | version |
      | v1 | 1       |
      | v2 | 2       |
      | v3 | 3       |
      | v4 | 4       |
    And every version has public files
    When the clean-up runs
    Then the versions left should be "v3, v4"
    And the public files of "v1, v2" should be gone
    And the public files of "v3, v4" should still be there
    And nothing should be pending

  Scenario: A version any of the last 10 revisions uses stays
    Given the "ftm" "fr" language pack versions:
      | id | version |
      | v1 | 1       |
      | v2 | 2       |
      | v3 | 3       |
      | v4 | 4       |
    And the recent revisions use "v1"
    When the clean-up runs
    Then the versions left should be "v1, v3, v4"

  Scenario: A production version stays until the old publishing flow is gone
    Given the "ftm" "fr" language pack versions:
      | id | version | status     |
      | v1 | 1       | production |
      | v2 | 2       |            |
      | v3 | 3       |            |
      | v4 | 4       |            |
    When the clean-up runs
    Then the versions left should be "v1, v3, v4"

  Scenario: The preview names exactly what the clean-up removes
    Given the "ftm" "fr" language pack versions:
      | id | version |
      | v1 | 1       |
      | v2 | 2       |
      | v3 | 3       |
    When the clean-up is previewed
    Then the preview should name "v1"
    And the versions left should be "v1, v2, v3"

  Scenario: Kept public files are deleted once no recent revision uses them
    Given the "ftm" "fr" language pack versions:
      | id | version |
      | v3 | 3       |
    And the deleted versions "gone-1, gone-2" are pending with public files
    And the recent revisions use "gone-2"
    When the clean-up runs
    Then the public files of "gone-1" should be gone
    And the public files of "gone-2" should still be there
    And the pending deletions should be "gone-2"

  Scenario: A pending id that still has a row is left alone
    Given the "ftm" "fr" language pack versions:
      | id | version |
      | v3 | 3       |
    And the deleted versions "v3" are pending with public files
    When the clean-up runs
    Then the public files of "v3" should still be there
    And the pending deletions should be "v3"

  Scenario: A removed version whose public files cannot all be deleted stays pending for the next clean-up
    Given the "ftm" "fr" language pack versions:
      | id | version |
      | v1 | 1       |
      | v2 | 2       |
      | v3 | 3       |
    And every version has public files
    And the content store fails to delete the icon of "v1"
    When the clean-up runs as "editor@curiouslearning.org"
    Then the versions left should be "v2, v3"
    And the pending deletions should be "v1"
    And "v1" should be pending as deleted by "editor@curiouslearning.org"

  Scenario: Each slot keeps its own newest 2: language, book and kind all count (T009)
    Given the pack versions:
      | id      | kind   | engine | book    | lang | version |
      | fr-1    | lang   | ftm    |         | fr   | 1       |
      | fr-2    | lang   | ftm    |         | fr   | 2       |
      | fr-3    | lang   | ftm    |         | fr   | 3       |
      | es-1    | lang   | ftm    |         | es   | 1       |
      | es-2    | lang   | ftm    |         | es   | 2       |
      | es-3    | lang   | ftm    |         | es   | 3       |
      | cat-1   | lang   | crwp   | the-cat | en   | 1       |
      | cat-2   | lang   | crwp   | the-cat | en   | 2       |
      | cat-3   | lang   | crwp   | the-cat | en   | 3       |
      | dog-1   | lang   | crwp   | the-dog | en   | 1       |
      | dog-2   | lang   | crwp   | the-dog | en   | 2       |
      | core-1  | core   | crwp   | the-cat |      | 1       |
      | core-2  | core   | crwp   | the-cat |      | 2       |
      | core-3  | core   | crwp   | the-cat |      | 3       |
      | eng-1   | engine | ftm    |         |      | 1       |
      | eng-2   | engine | ftm    |         |      | 2       |
    When the clean-up runs
    Then the versions left should be "cat-2, cat-3, core-2, core-3, dog-1, dog-2, eng-1, eng-2, es-2, es-3, fr-2, fr-3"

  Scenario: While a publish runs, the clean-up removes the rows but keeps every public file pending (T010)
    Given the "ftm" "fr" language pack versions:
      | id | version |
      | v1 | 1       |
      | v2 | 2       |
      | v3 | 3       |
    And every version has public files
    And the deleted versions "gone-1" are pending with public files
    And a publish is running
    When the clean-up runs
    Then the versions left should be "v2, v3"
    And the public files of "v1, gone-1" should still be there
    And the pending deletions should be "gone-1, v1"

  Scenario: A version a manifest pins after the scan stays, and the clean-up does not report it (#121 review)
    Given the "ftm" "fr" language pack versions:
      | id | version |
      | v1 | 1       |
      | v2 | 2       |
      | v3 | 3       |
      | v4 | 4       |
    And every version has public files
    And a manifest pins "v1" just after the clean-up's scan
    When the clean-up runs
    Then the versions left should be "v1, v3, v4"
    And the clean-up should report "v2" removed, 40100000 bytes freed
    And the public files of "v2" should be gone
    And the public files of "v1, v3, v4" should still be there
    And nothing should be pending
