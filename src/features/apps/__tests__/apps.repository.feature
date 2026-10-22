Feature: Apps repository contract
  Every AppsRepository implementation (the mock and Postgres) behaves the same, starting from the seed: the app
  "Feed The Monster" with the FTM content schema 2.1.0 and one English content "English – starter levels". Languages
  are the languages fixtures (en, es, fr, haitian-creole, sw); "xx" does not exist.

  Background:
    Given an apps repository seeded with the seed

  Scenario: The seed holds Feed The Monster and its English starter content, documents unchanged
    Then the app names should be "Feed The Monster"
    And the app "Feed The Monster" should have the schema version "2.1.0" and exactly the compiled schema of its version 1
    And the contents of "Feed The Monster" should be "English – starter levels (en)"
    And the content "English – starter levels" should be stamped "2.1.0"
    And the content "English – starter levels" should hold exactly the English starter fixture
    And that document should have 3 levels and the feedback audio 2 starting with a space
    And "Feed The Monster" should count 1 content
    And "en" should count 1 app content
    And "fr" should count 0 app contents

  Scenario: App names are unique, case-sensitively, and listed locale-aware
    When I insert the app "Zebra"
    Then the write should return the app "Zebra"
    When I insert the app "alpha"
    And I insert the app "feed the monster"
    Then the app names should be "alpha, feed the monster, Feed The Monster, Zebra"
    When I insert the app "Zebra"
    Then the write should report "taken"
    And "Zebra" should count 0 contents

  Scenario: Updating an app
    Given the app "Zebra"
    When I rename the app "Zebra" to "Yak"
    Then the write should return the app "Yak"
    When I rename the app "Yak" to "Feed The Monster"
    Then the write should report "taken"
    When I give the app "Yak" a schema with the version "2.0.0"
    Then the write should return the app "Yak" with the schema version "2.0.0"
    When I update the app "Yak" with nothing
    Then the write should return the app "Yak" with the schema version "2.0.0"
    When I rename an unknown app to "Zz"
    Then the write should report "not-found"

  Scenario: An app remembers when its schema was last fetched from the app
    Then the app "Feed The Monster" should have no schema fetch time
    When I insert the app "Fetched" fetched at "2026-10-20T08:00:00.000Z"
    Then the app "Fetched" should have the schema fetch time "2026-10-20T08:00:00.000Z"
    When I rename the app "Fetched" to "Still fetched"
    Then the app "Still fetched" should have the schema fetch time "2026-10-20T08:00:00.000Z"
    When I mark the schema of the app "Still fetched" as fetched at "2026-10-21T09:30:00.123Z"
    Then the write should return the app "Still fetched" with the schema fetch time "2026-10-21T09:30:00.123Z"
    And the app "Still fetched" should have the schema fetch time "2026-10-21T09:30:00.123Z"
    When I mark the schema of the app "Still fetched" as uploaded
    Then the app "Still fetched" should have no schema fetch time

  Scenario: An app with contents cannot be deleted
    When I delete the app "Feed The Monster"
    Then the write should report "in-use"
    Given the app "Zebra"
    When I delete the app "Zebra"
    Then the write should return the app "Zebra"
    And the app names should be "Feed The Monster"
    When I delete an unknown app
    Then the write should report "not-found"

  Scenario: Contents need their app and language, and a name is unique per app and language
    When I insert the content "Level pack" in "fr" for "Feed The Monster"
    Then the write should return the content "Level pack"
    When I insert the content "Level pack" in "fr" for "Feed The Monster"
    Then the write should report "taken"
    When I insert the content "Level pack" in "es" for "Feed The Monster"
    Then the write should return the content "Level pack"
    When I insert the content "Other" in "xx" for "Feed The Monster"
    Then the write should report "no-language"
    When I insert the content "Other" in "en" for an unknown app
    Then the write should report "no-app"
    And "Feed The Monster" should count 3 contents
    And "fr" should count 1 app content

  Scenario: Contents are listed without their document, by name then language, optionally for one language
    When I insert the content "Alpha" in "fr" for "Feed The Monster"
    And I insert the content "Alpha" in "es" for "Feed The Monster"
    And I insert the content "zulu" in "en" for "Feed The Monster"
    Then the contents of "Feed The Monster" should be "Alpha (es), Alpha (fr), English – starter levels (en), zulu (en)"
    And the contents of "Feed The Monster" in "en" should be "English – starter levels (en), zulu (en)"
    And the contents of "Feed The Monster" in "sw" should be ""
    And no listed content should carry a document

  Scenario: Updating a content
    Given the content "Level pack" in "fr" for "Feed The Monster"
    When I rename the content "Level pack" to "English – starter levels"
    Then the write should return the content "English – starter levels"
    When I move the content "English – starter levels" in "fr" to "en"
    Then the write should report "taken"
    When I move the content "English – starter levels" in "fr" to "xx"
    Then the write should report "no-language"
    When I move the content "English – starter levels" in "fr" to "sw"
    Then the write should return the content "English – starter levels" in "sw"
    When I replace the document of the content "English – starter levels" in "sw" stamped "0.9.0"
    Then the write should return the content "English – starter levels" in "sw" stamped "0.9.0"
    When I update the content "English – starter levels" in "sw" with nothing
    Then the write should return the content "English – starter levels" in "sw" stamped "0.9.0"
    When I rename an unknown content to "Zz"
    Then the write should report "not-found"

  Scenario: Deleting contents frees the app
    When I delete the content "English – starter levels"
    Then the write should return the content "English – starter levels"
    And "Feed The Monster" should count 0 contents
    When I delete the content "English – starter levels" again
    Then the write should report "not-found"
    When I delete the app "Feed The Monster"
    Then the write should return the app "Feed The Monster"

  Scenario: Deletes racing with content inserts never leave a content without its app
    When an app is deleted while a content is inserted for it, 10 times
    Then no round should have both deleted the app and kept the content

  # ── Spec 017: the active schema version and the mirror sync time (migration 0014) ──────────────────────────────

  Scenario: A new app has no active schema version
    When I insert the app "Zebra"
    Then the app "Zebra" should have no active schema version
    When I rename the app "Zebra" to "Yak"
    Then the app "Yak" should have no active schema version

  Scenario: A new content has no sync time and keeps it through a patch that does not set it
    When I insert the content "Level pack" in "fr" for "Feed The Monster"
    Then the content "Level pack" should have no sync time
    When I replace the document of the content "Level pack" in "fr" stamped "0.9.0"
    Then the content "Level pack" should have no sync time
    When I mark the content "Level pack" as synced at "2026-10-22T10:00:00.000Z"
    Then the content "Level pack" should have the sync time "2026-10-22T10:00:00.000Z"
    When I rename the content "Level pack" to "Level pack 2"
    Then the content "Level pack 2" should have the sync time "2026-10-22T10:00:00.000Z"

  # ── Spec 017: schema versions (saving never activates, except an app's first version) ─────────────────────────

  Scenario: The seed: Feed The Monster has version 1, the legacy import of its 2.1.0 schema, active since the seed
    Then the app "Feed The Monster" should have 1 schema version
    And its version 1 should be "2.1.0" from "legacy" by "system", holding the FTM definition fixture
    And the app "Feed The Monster" should be on version 1, holding its compiled schema
    And the activations of "Feed The Monster" should be "1 from none by system"

  Scenario: An app's first version gets revision 1 and is activated with it, by its saver
    Given the app "Zebra"
    When I save the version "2.1.0" of "Zebra" on no base, by "admin@curiouslearning.org" at "2026-10-22T10:00:00.000Z"
    Then the write should return revision 1, activated
    And the app "Zebra" should be on version 1, holding its compiled schema
    And the app "Zebra" should have been updated at "2026-10-22T10:00:00.000Z"
    And the activations of "Zebra" should be "1 from none by admin@curiouslearning.org"

  Scenario: A second version gets revision 2 and changes nothing else
    Given the app "Zebra"
    And I save the version "1.0.0" of "Zebra" on no base, by "admin@curiouslearning.org" at "2026-10-22T10:00:00.000Z"
    When I save the version "2.0.0" of "Zebra" on base 1, by "other@curiouslearning.org" at "2026-10-22T11:00:00.000Z"
    Then the write should return revision 2, not activated
    And the app "Zebra" should be on version 1, holding its compiled schema
    And the app "Zebra" should have been updated at "2026-10-22T10:00:00.000Z"
    And the activations of "Zebra" should be "1 from none by admin@curiouslearning.org"
    And the stored version 2 of "Zebra" should keep its version suggestion

  Scenario: Saving is refused for an unknown app, a stale base, a taken string and a string not greater than the latest
    Given the app "Zebra"
    And I save the version "1.0.0" of "Zebra" on no base, by "admin@curiouslearning.org" at "2026-10-22T10:00:00.000Z"
    And I save the version "3.0.0" of "Zebra" on base 1, by "admin@curiouslearning.org" at "2026-10-22T10:01:00.000Z"
    When I save the version "4.0.0" of an unknown app on no base
    Then the write should report "not-found"
    When I save the version "4.0.0" of "Zebra" on base 1, by "admin@curiouslearning.org" at "2026-10-22T10:02:00.000Z"
    Then the write should report a conflict with the latest revision 2
    When I save the version "4.0.0" of "Zebra" on no base, by "admin@curiouslearning.org" at "2026-10-22T10:02:00.000Z"
    Then the write should report a conflict with the latest revision 2
    When I save the version "1.0.0" of "Zebra" on base 2, by "admin@curiouslearning.org" at "2026-10-22T10:02:00.000Z"
    Then the write should report the version taken by revision 1
    When I save the version "2.0.0" of "Zebra" on base 2, by "admin@curiouslearning.org" at "2026-10-22T10:02:00.000Z"
    Then the write should report a version not greater than "3.0.0"
    When I save the version "3.0.0-rc.1" of "Zebra" on base 2, by "admin@curiouslearning.org" at "2026-10-22T10:02:00.000Z"
    Then the write should report a version not greater than "3.0.0"
    And the app "Zebra" should have 2 schema versions

  Scenario: A first version may use any valid version string
    Given the app "Zebra"
    When I save the version "0.0.1-alpha" of "Zebra" on no base, by "admin@curiouslearning.org" at "2026-10-22T10:00:00.000Z"
    Then the write should return revision 1, activated

  Scenario: Two saves on the same base at once: one wins, the other is a conflict
    Given the app "Zebra"
    And I save the version "1.0.0" of "Zebra" on no base, by "admin@curiouslearning.org" at "2026-10-22T10:00:00.000Z"
    When two saves of "Zebra" on base 1 run at the same time, as "1.1.0" and "1.2.0"
    Then one save should be revision 2 and the other a conflict with the latest revision 2
    And the app "Zebra" should have 2 schema versions

  Scenario: Versions are listed newest first, with active, latest and content counts; one is found by revision
    Given the app "Zebra"
    And I save the version "1.0.0" of "Zebra" on no base, by "admin@curiouslearning.org" at "2026-10-22T10:00:00.000Z"
    And I save the version "2.0.0" of "Zebra" on base 1, by "admin@curiouslearning.org" at "2026-10-22T10:01:00.000Z"
    And the content "Level pack" in "fr" for "Zebra"
    Then the versions of "Zebra" should be:
      | revision | schemaVersion | active | latest | contentCount | missingContentCount |
      | 2        | 2.0.0         | false  | true   | 0            | 1                   |
      | 1        | 1.0.0         | true   | false  | 0            | 1                   |
    And no listed version should carry its documents
    And version 2 of "Zebra" should be found with the string "2.0.0"
    And version 3 of "Zebra" should not be found
    And the versions of an unknown app should be empty

  Scenario: Deleting an app deletes its versions and activations
    Given the app "Zebra"
    And I save the version "1.0.0" of "Zebra" on no base, by "admin@curiouslearning.org" at "2026-10-22T10:00:00.000Z"
    When I delete the app "Zebra"
    Then the write should return the app "Zebra"
    And no schema version or activation of the deleted app should remain
