Feature: Languages and the phonics rows and app contents that refer to them stay consistent (spec 009 FR-009, spec 010 FR-010)
  There are no foreign keys. The repositories, wired together in src/shared/data/repositories.ts, make "create a
  grapheme, phoneme or word for a language" and "delete a language that nothing refers to" atomic with each other:
  on Postgres the create locks the language row FOR SHARE and the delete locks it FOR UPDATE before counting. The
  mocks and Postgres pass the same scenarios.

  Background:
    Given the repositories of the data source, freshly seeded
    And a language "zu" with no content

  Scenario: Creates for a language that no longer exists are refused by the repository
    When the language "zu" is deleted
    Then creating a grapheme in "zu" should report "no-language"
    And creating a phoneme in "zu" should report "no-language"
    And creating a word in "zu" should report "no-language"
    And "zu" should count 0 phonics items

  Scenario: The repository refuses to delete a language that phonics rows refer to
    When a phoneme is created in "zu"
    Then deleting the language "zu" should report "in-use"
    And the language "zu" should still exist

  Scenario: A language with nothing referring to it is deleted
    Then deleting the language "zu" should report "true"

  Scenario: Deletes racing with creates never leave a row without its language
    When the language "zu" is deleted while a grapheme or a phoneme is created in it, 20 times
    Then no round should have both deleted the language and kept the new row

  Scenario: App contents for a language that no longer exists are refused by the repository (spec 010)
    When the language "zu" is deleted
    Then creating an app content in "zu" should report "no-language"
    And moving the seeded app content to "zu" should report "no-language"

  Scenario: The repository refuses to delete a language that an app content uses (spec 010)
    When an app content is created in "zu"
    Then deleting the language "zu" should report "in-use"
    And the language "zu" should still exist

  Scenario: Deletes racing with app content creates never leave a content without its language (spec 010)
    When the language "zu" is deleted while an app content is created in it, 20 times
    Then no round should have both deleted the language and kept the new row

  Scenario: The repository refuses to delete a language that has a recording, and to record one in a language that is gone (Git Issue #39)
    When a recording is kept in "zu"
    Then deleting the language "zu" should report "in-use"
    And the language "zu" should still exist
    Given a language "xh" with no content
    When what a letter's audio is made of is kept in "xh"
    Then deleting the language "xh" should report "in-use"
    Given a language "st" with no content
    When the language "st" is deleted
    Then keeping a recording in "st" should be refused as "no-language"

  Scenario: Deleting a language deletes the reviews of its deleted assets, and none is added once it is gone (Git Issue #40)
    When an asset of "zu" is reviewed and deleted
    Then deleting the language "zu" should report "true"
    And the reviews should be gone
    And reviewing an asset of "zu" should report "no-language"

  Scenario: Deleting a language deletes its review assignments, and only its own; none is made once it is gone (Git Issue #62)
    Given a language "xh" with no content
    When a review is assigned in "zu" and in "xh"
    And the language "zu" is deleted
    Then the review assignment in "zu" should be gone with its checks, and the one in "xh" kept
    And assigning a review in "zu" should report "no-language"

  Scenario: A language kept for its recordings stays with its reviewers (Git Issues #39 and #61)
    Given a reviewer of "zu, en"
    When a recording is kept in "zu"
    Then deleting the language "zu" should report "in-use"
    And the reviewer should cover "zu, en"

  Scenario: Deletes racing with recordings and new reviewers all finish, and leave nothing without its language (Git Issues #39 and #61)
    When a language is deleted while a recording is kept in it, 20 times
    Then no round should have both deleted the language and kept the new row

  Scenario: Deletes racing with real uploads to a syllable all finish, and leave no recording without its language (Git Issue #39)
    When a language is deleted while a recording is uploaded to its syllable, 20 times
    Then no round should have both deleted the language and kept the new row

  Scenario: Deleting a language deletes its app overrides, and only its own (spec 029 FR-011)
    Then the language "haitian-creole" should have 1 app override
    And the language "en" should have 2 app overrides
    And deleting the language "haitian-creole" should report "true"
    And the language "haitian-creole" should have 0 app overrides
    And the language "en" should have 2 app overrides

  Scenario: A reviewer is not given a language that no longer exists (Git Issue #61)
    Given a removed reviewer
    When the language "zu" is deleted
    Then adding, changing and re-adding a reviewer of "en, zu" should each report "no-language"

  Scenario: Deleting a language answers whom it was taken from (review of #178)
    Given a reviewer of "zu, en"
    When the language "zu" is deleted
    Then it should have been taken from the reviewer
    And the reviewer should cover "en"

  Scenario: Deleting a language answers the groups it was taken from (Git Issue #65)
    Given a group that lists a manifest of "zu"
    When the language "zu" is deleted
    Then it should have been taken from the group

  Scenario: A language deleted while it is given to reviewers stays with none of them (Git Issue #61)
    A later language with the same code would otherwise be theirs.
    Given a removed reviewer
    When the language "zu" is deleted while reviewers of it are added, changed and re-added, 20 times
    Then no reviewer should be left with the deleted language
