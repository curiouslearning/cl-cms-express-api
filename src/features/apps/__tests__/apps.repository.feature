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

  Scenario: An engine has at most one app (spec 040); the seed links none
    Then the app "Feed The Monster" should be linked to no engine
    And the engine "ftm" should have no app
    When I link the app "Feed The Monster" to the engine "ftm"
    Then the write should return the app "Feed The Monster"
    And the app of the engine "ftm" should be "Feed The Monster"
    When I insert the app "Cat books"
    Then the app "Cat books" should be linked to no engine
    When I link the app "Cat books" to the engine "crwp"
    Then the write should return the app "Cat books"
    And the app of the engine "crwp" should be "Cat books"
    When I link the app "Cat books" to the engine "crwp"
    Then the write should return the app "Cat books"
    When I link the app "Cat books" to the engine "ftm"
    Then the write should report "engine-taken"
    And the app "Cat books" should be linked to the engine "crwp"
    When I insert the app "Other FTM" linked to the engine "ftm"
    Then the write should report "engine-taken"
    And the app names should be "Cat books, Feed The Monster"
    When I insert the app "Taken name" linked to the engine "crwp"
    Then the write should report "engine-taken"
    When I insert the app "Feed The Monster" linked to the engine "other"
    Then the write should report "taken"
    When I unlink the app "Cat books"
    Then the app "Cat books" should be linked to no engine
    And the engine "crwp" should have no app
    When I insert the app "Cat books 2" linked to the engine "crwp"
    Then the write should return the app "Cat books 2"
    When I delete the app "Cat books 2"
    Then the engine "crwp" should have no app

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

  Scenario: Every write of this release records its sync time; a write that sets it explicitly keeps that
    When I insert the content "Level pack" in "fr" for "Feed The Monster"
    Then the content "Level pack" should have the sync time "2026-10-20T00:00:00.000Z"
    When I replace the document of the content "Level pack" in "fr" stamped "0.9.0"
    Then the content "Level pack" should have the sync time "2026-10-21T00:00:00.000Z"
    When I mark the content "Level pack" as synced at "2026-10-22T10:00:00.000Z"
    Then the content "Level pack" should have the sync time "2026-10-22T10:00:00.000Z"
    When I rename the content "Level pack" to "Level pack 2"
    Then the content "Level pack 2" should have the sync time "2026-10-21T00:00:00.000Z"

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
    When I save a content version of "Level pack" for revision 2 of "Zebra"
    Then the versions of "Zebra" should be:
      | revision | schemaVersion | active | latest | contentCount | missingContentCount |
      | 2        | 2.0.0         | false  | true   | 1            | 0                   |
      | 1        | 1.0.0         | true   | false  | 0            | 1                   |
    And no listed version should carry its documents
    And version 2 of "Zebra" should be found with the string "2.0.0"
    And version 3 of "Zebra" should not be found
    And the versions of an unknown app should be empty

  Scenario: apps.schema holds the mirror of the active version: its compiled schema without x-cms-ref (T022)
    Given the app "Zebra"
    When I save the version "1.0.0" of "Zebra" with a reference field on no base
    Then the app "Zebra" should hold the mirror of version 1: no x-cms-ref, everything else equal
    When I save the version "2.0.0" of "Zebra" with a reference field on base 1
    And I activate revision 2 of "Zebra" by "admin@curiouslearning.org" at "2026-10-23T10:00:00.000Z"
    Then the app "Zebra" should hold the mirror of version 2: no x-cms-ref, everything else equal

  Scenario: An app inserted with its first version stores both atomically; a refused one stores neither
    When I insert the app "Zebra" with its first version "1.0.0"
    Then the write should return the app "Zebra"
    And the app "Zebra" should be on version 1, holding its compiled schema
    And the activations of "Zebra" should be "1 from none by editor@curiouslearning.org"
    When I insert the app "Yak" with the first version of "Zebra" again
    Then the write should report "taken"
    And the app names should be "Feed The Monster, Zebra"
    And the app "Zebra" should have 1 schema version
    When I insert the app "Zebra" with its first version "2.0.0"
    Then the write should report "taken"
    And the app "Zebra" should have 1 schema version

  Scenario: Deleting an app deletes its versions and activations
    Given the app "Zebra"
    And I save the version "1.0.0" of "Zebra" on no base, by "admin@curiouslearning.org" at "2026-10-22T10:00:00.000Z"
    When I delete the app "Zebra"
    Then the write should return the app "Zebra"
    And no schema version or activation of the deleted app should remain

  # ── Spec 017: content versions, references and the mirror ─────────────────────────────────────────────────────
  # "Zebra" gets version 1 (active) and 2 below; a content version "vN" is saved by these steps with a document
  # {"title": "vN"} and the references listed.

  Scenario: The seed: the English starter has a content version for revision 1, without references, and is synced
    Then the content "English – starter levels" should have 1 content version, for revision 1, live, without references
    And the content "English – starter levels" should be synced
    And the versions of "Feed The Monster" should be:
      | revision | schemaVersion | active | latest | contentCount | missingContentCount |
      | 1        | 2.1.0         | true   | true   | 1            | 0                   |

  Scenario: A content inserted with its first version stores both and its references; a refused insert stores none
    Given the app "Zebra" with the versions "1.0.0" and "2.0.0"
    When I insert the content "Pack" in "fr" for "Zebra" with the version "v1" for revision 1 referencing "grapheme g1 at /a, sound s1 at /b"
    Then the write should return the content "Pack"
    And the content "Pack" should mirror "v1" stamped "1.0.0"
    And the content "Pack" should be synced
    And the live versions of "Pack" should be "v1 for 1"
    And the references of the live versions of "Pack" should be "v1 /a grapheme g1, v1 /b sound s1"
    When I insert the content "Pack" in "fr" for "Zebra" with the version "v2" for revision 1 referencing "word w1 at /c"
    Then the write should report "taken"
    And no content version "v2" should exist

  Scenario: A newer version for the same schema version is live and replaces its references; other schema versions keep theirs
    Given the app "Zebra" with the versions "1.0.0" and "2.0.0"
    And the content "Pack" in "fr" for "Zebra" with the version "v1" for revision 1 referencing "grapheme g1 at /a"
    When I save the version "v2" of "Pack" for revision 2 referencing "grapheme g2 at /a"
    And I save the version "v3" of "Pack" for revision 1 referencing "sound s1 at /x"
    Then the live versions of "Pack" should be "v3 for 1, v2 for 2"
    And the versions of "Pack" should be "v3 live, v2 live, v1 superseded"
    And the references of the live versions of "Pack" should be "v3 /x sound s1, v2 /a grapheme g2"
    And the content "Pack" should mirror "v3" stamped "1.0.0"

  Scenario: Two versions saved in the same millisecond keep their order: the second is live
    Given the app "Zebra" with the versions "1.0.0" and "2.0.0"
    And the content "Pack" in "fr" for "Zebra" with the version "v1" for revision 1 referencing ""
    When I save the versions "v2" and "v3" of "Pack" for revision 1 at the same instant
    Then the live versions of "Pack" should be "v3 for 1"

  Scenario: The mirror holds the served version, else the newest live one
    Given the app "Zebra" with the versions "1.0.0" and "2.0.0"
    And the content "Pack" in "fr" for "Zebra" with the version "v1" for revision 1 referencing ""
    When I save the version "v2" of "Pack" for revision 2 referencing ""
    Then the content "Pack" should mirror "v1" stamped "1.0.0"
    When I insert the content "Future" in "fr" for "Zebra" with the version "f1" for revision 2 referencing ""
    And I save the version "f2" of "Future" for revision 2 referencing ""
    Then the content "Future" should mirror "f2" stamped "2.0.0"

  Scenario: Saving a version moves the content to another language, renames it, and checks both
    Given the app "Zebra" with the versions "1.0.0" and "2.0.0"
    And the content "Pack" in "fr" for "Zebra" with the version "v1" for revision 1 referencing ""
    And the content "Other" in "es" for "Zebra"
    When I save the version "v2" of "Pack" for revision 1 moving it to "es"
    Then the write should return the content "Pack" in "es"
    When I save the version "v3" of "Pack" for revision 1 moving it to "xx"
    Then the write should report "no-language"
    When I save the version "v4" of "Pack" for revision 1 renaming it "Other"
    Then the write should report "taken"
    When I save the version "v5" of an unknown content for revision 1
    Then the write should report "not-found"
    And the live versions of "Pack" should be "v2 for 1"

  Scenario: A rename creates no version and records the sync time; a delete removes the versions and references
    Given the app "Zebra" with the versions "1.0.0" and "2.0.0"
    And the content "Pack" in "fr" for "Zebra" with the version "v1" for revision 1 referencing "grapheme g1 at /a"
    When I rename the content "Pack" to "Renamed"
    Then the content "Renamed" should be synced
    And the live versions of "Renamed" should be "v1 for 1"
    When I delete the content "Renamed"
    Then no content version "v1" should exist
    And 0 contents should reference "grapheme g1"

  Scenario: Reading versions: newest first with live, one by id (not of another content), live ones per content
    Given the app "Zebra" with the versions "1.0.0" and "2.0.0"
    And the content "Pack" in "fr" for "Zebra" with the version "v1" for revision 1 referencing ""
    And the content "Other" in "es" for "Zebra" with the version "o1" for revision 1 referencing ""
    When I save the version "v2" of "Pack" for revision 1 referencing ""
    Then the version "v1" of "Pack" should be found, superseded, with its document
    And the version "v2" of "Pack" should be found, live, with its document
    And the version "o1" of "Pack" should not be found
    And the live version of "Pack" for revision 1 should be "v2"
    And the live version of "Pack" for revision 2 should be none

  # Git Issue #120: a document written with a bearer token is a draft until a signed-in editor accepts or discards it.
  # Drafts are in their own table: no read of the content versions sees one.
  Scenario: A draft is stored apart from the versions: never a version, never live, no references, not counted, not ready
    Given the app "Zebra" with the versions "1.0.0" and "2.0.0"
    And the content "Pack" in "fr" for "Zebra" with the version "v1" for revision 1 referencing "grapheme g1 at /a"
    When I draft the version "d1" of "Pack" for revision 1
    And I draft the version "d2" of "Pack" for revision 2
    Then the write should return the draft "d2", pending
    And the live versions of "Pack" should be "v1 for 1"
    And the live version of "Pack" for revision 2 should be none
    And the references of the live versions of "Pack" should be "v1 /a grapheme g1"
    And the content "Pack" should mirror "v1" stamped "1.0.0"
    And the content "Pack" should be synced
    And the versions of "Pack" should be "v1 live"
    And no content version "d1" should exist
    And the draft "d1" of "Pack" should be found, "pending", with its document
    And the versions of "Zebra" should be:
      | revision | schemaVersion | active | latest | contentCount | missingContentCount |
      | 2        | 2.0.0         | false  | true   | 0            | 1                   |
      | 1        | 1.0.0         | true   | false  | 1            | 0                   |
    And the readiness of revision 2 of "Zebra" should be "Pack fr missing-version"
    When I draft the version "d3" of an unknown content for revision 1
    Then the write should report "not-found"

  Scenario: A newer pending draft supersedes the earlier one of the same schema version, not another's
    Given the app "Zebra" with the versions "1.0.0" and "2.0.0"
    And the content "Pack" in "fr" for "Zebra" with the version "v1" for revision 1 referencing ""
    When I draft the version "d1" of "Pack" for revision 1
    And I draft the version "d2" of "Pack" for revision 2
    And I draft the version "d3" of "Pack" for revision 1
    Then the drafts of "Pack" should be "d3 pending, d2 pending, d1 superseded"

  Scenario: A proposed document is drafts and no content row: not a content, not counted, not blocking; its name must be free
    Given the app "Zebra" with the versions "1.0.0" and "2.0.0"
    And the content "Pack" in "fr" for "Zebra" with the version "v1" for revision 1 referencing ""
    When I propose the document "Story" in "fr" for "Zebra" with the draft "p1" for revision 1
    Then the write should return the draft "p1", pending
    And the contents of "Zebra" should be "Pack (fr)"
    And the content count of "Zebra" should be 1
    And the readiness of revision 2 of "Zebra" should be "Pack fr missing-version"
    And the proposals of "Zebra" should be "Story (fr) p1"
    When I propose the draft "p2" of the proposed document "Story" for revision 1
    Then the proposals of "Zebra" should be "Story (fr) p2"
    And the drafts of the proposed document "Story" should be "p2 pending, p1 superseded"
    When I propose the document "Pack" in "fr" for "Zebra" with the draft "p3" for revision 1
    Then the write should report "taken"
    When I propose the document "Story" in "fr" for "Zebra" with the draft "p4" for revision 1
    Then the write should report "taken"
    When I propose a document for an unknown app
    Then the write should report "no-app"

  Scenario: Accepting a proposed document's draft creates its content row and first live version, in one write
    Given the app "Zebra" with the versions "1.0.0" and "2.0.0"
    And I propose the document "Story" in "fr" for "Zebra" with the draft "p1" for revision 1
    When I accept the draft "p1" of the proposed document "Story" as the version "a1" for revision 1 referencing "grapheme g1 at /a"
    Then the write should return the content "Story"
    And the live versions of "Story" should be "a1 for 1"
    And the references of the live versions of "Story" should be "a1 /a grapheme g1"
    And the content "Story" should mirror "a1" stamped "1.0.0"
    And the drafts of "Story" should be "p1 accepted by the reviewer"
    And the proposals of "Zebra" should be ""

  Scenario: A person's document may take a proposed document's name; accepting the proposal is then refused and changes nothing
    Given the app "Zebra" with the versions "1.0.0" and "2.0.0"
    And I propose the document "Story" in "fr" for "Zebra" with the draft "p1" for revision 1
    When I insert the content "Story" in "fr" for "Zebra" with the version "v1" for revision 1 referencing ""
    Then the write should return the content "Story"
    When I accept the draft "p1" of the proposed document "Story" as the version "a1" for revision 1 referencing ""
    Then the write should report "taken"
    And no content version "a1" should exist
    And the drafts of the proposed document "Story" should be "p1 pending"
    And the proposals of "Zebra" should be "Story (fr) p1"
    And the contents of "Zebra" should be "Story (fr)"

  Scenario: A proposed document never blocks deleting its app: the app's delete deletes it and its drafts
    Given the app "Zebra" with the versions "1.0.0" and "2.0.0"
    And I propose the document "Story" in "fr" for "Zebra" with the draft "p1" for revision 1
    And I propose the draft "p2" of the proposed document "Story" for revision 2
    When I delete the app "Zebra"
    Then the write should return the app "Zebra"
    And the drafts of the proposed document "Story" should be ""
    And no schema version or activation of the deleted app should remain

  Scenario: Discarding or deleting a proposed document leaves nothing listed; a content is not a proposed document
    Given the app "Zebra" with the versions "1.0.0" and "2.0.0"
    And the content "Pack" in "fr" for "Zebra" with the version "v1" for revision 1 referencing ""
    And I propose the document "Story" in "fr" for "Zebra" with the draft "p1" for revision 1
    And I propose the document "Tale" in "fr" for "Zebra" with the draft "t1" for revision 1
    When I discard the draft "p1" of the proposed document "Story"
    Then the write should return the draft "p1", discarded by the reviewer
    And the proposals of "Zebra" should be "Tale (fr) t1"
    When I delete the proposed document "Tale"
    Then the write should report "deleted"
    And the proposals of "Zebra" should be ""
    And the drafts of the proposed document "Tale" should be ""
    When I delete the proposed document "Pack"
    Then the write should report "not-found"
    And the contents of "Zebra" should be "Pack (fr)"

  Scenario: Accepting a pending draft stores the live version and marks the draft, in one write; a draft that is not pending is refused
    Given the app "Zebra" with the versions "1.0.0" and "2.0.0"
    And the content "Pack" in "fr" for "Zebra" with the version "v1" for revision 1 referencing "grapheme g1 at /a"
    And I draft the version "d1" of "Pack" for revision 1
    When I accept the draft "d1" of "Pack" as the version "a1" for revision 1 referencing "sound s1 at /b"
    Then the write should return the content "Pack"
    And the live versions of "Pack" should be "a1 for 1"
    And the versions of "Pack" should be "a1 live, v1 superseded"
    And the references of the live versions of "Pack" should be "a1 /b sound s1"
    And the content "Pack" should mirror "a1" stamped "1.0.0"
    And the drafts of "Pack" should be "d1 accepted by the reviewer"
    When I accept the draft "d1" of "Pack" as the version "a2" for revision 1 referencing ""
    Then the write should report "not-pending"
    And no content version "a2" should exist
    When I accept the draft "zz" of "Pack" as the version "a4" for revision 1 referencing ""
    Then the write should report "not-found"
    When I discard the draft "d1" of "Pack"
    Then the write should report "not-pending"

  Scenario: Discarding a pending draft marks it and changes nothing else
    Given the app "Zebra" with the versions "1.0.0" and "2.0.0"
    And the content "Pack" in "fr" for "Zebra" with the version "v1" for revision 1 referencing ""
    And I draft the version "d1" of "Pack" for revision 1
    When I discard the draft "d1" of "Pack"
    Then the write should return the draft "d1", discarded by the reviewer
    And the live versions of "Pack" should be "v1 for 1"
    And the content "Pack" should mirror "v1" stamped "1.0.0"
    When I discard the draft "zz" of "Pack"
    Then the write should report "not-found"

  Scenario: Reference counts and usages: distinct contents over live versions of every schema version, not superseded ones
    Given the app "Zebra" with the versions "1.0.0" and "2.0.0"
    And the content "Pack" in "fr" for "Zebra" with the version "v1" for revision 1 referencing "grapheme g1 at /a, sound s1 at /b"
    And the content "Alpha" in "es" for "Zebra" with the version "a1" for revision 2 referencing "grapheme g1 at /z"
    Then 2 contents should reference "grapheme g1"
    And 2 contents should reference "grapheme g1, sound s1"
    And 1 content should reference "sound s1"
    And the usages of "grapheme g1, sound s1" should be:
      | content | language | version | revision | schemaVersion | active | references                  |
      | Alpha   | es       | a1      | 2        | 2.0.0         | false  | /z grapheme g1              |
      | Pack    | fr       | v1      | 1        | 1.0.0         | true   | /a grapheme g1, /b sound s1 |
    When I save the version "v2" of "Pack" for revision 1 referencing "word w1 at /a"
    Then 1 content should reference "grapheme g1"
    And 0 contents should reference "sound s1"
    And the usages of "word w1" should be:
      | content | language | version | revision | schemaVersion | active | references |
      | Pack    | fr       | v2      | 1        | 1.0.0         | true   | /a word w1 |

  Scenario: Unsynced contents: unversioned ones and ones the previous release edited since this release wrote them
    Given the app "Zebra" with the versions "1.0.0" and "2.0.0"
    And the content "Pack" in "fr" for "Zebra" with the version "v1" for revision 1 referencing ""
    And the content "Plain" in "es" for "Zebra"
    And the previous release created the content "Legacy" in "sw" for "Zebra"
    And the previous release edited the content "Pack" at "2026-10-23T00:00:00.000Z"
    Then the unsynced contents of "Zebra" should be "Legacy, Pack"
    And the unsynced contents should include "Legacy, Pack" and not "English – starter levels, Plain"

  # ── Spec 017: activation and readiness (contract §8.1a) ───────────────────────────────────────────────────────

  Scenario: Readiness lists contents without a live version for the target and contents with a previous-release edit
    Given the app "Zebra" with the versions "1.0.0" and "2.0.0"
    And the content "Pack" in "fr" for "Zebra" with the version "v1" for revision 1 referencing ""
    And the content "Alpha" in "es" for "Zebra" with the version "a1" for revision 1 referencing ""
    And the previous release created the content "Legacy" in "sw" for "Zebra"
    When I save the version "a2" of "Alpha" for revision 2 referencing ""
    Then the readiness of revision 2 of "Zebra" should be "Legacy sw missing-version, Pack fr missing-version"
    And the readiness of revision 1 of "Zebra" should be "Legacy sw missing-version"
    When the previous release edited the content "Alpha" at "2026-10-23T00:00:00.000Z"
    Then the readiness of revision 2 of "Zebra" should be "Alpha es previous-release-edit, Legacy sw missing-version, Pack fr missing-version"

  Scenario: Activating an already active version writes nothing; a blocked one writes nothing and lists every blocker
    Given the app "Zebra" with the versions "1.0.0" and "2.0.0"
    And the content "Pack" in "fr" for "Zebra" with the version "v1" for revision 1 referencing ""
    And the content "Alpha" in "es" for "Zebra" with the version "a1" for revision 1 referencing ""
    When I activate revision 1 of "Zebra" by "admin@curiouslearning.org" at "2026-10-23T10:00:00.000Z"
    Then the activation should report "already-active"
    When I activate revision 2 of "Zebra" by "admin@curiouslearning.org" at "2026-10-23T10:00:00.000Z"
    Then the activation should be blocked by "Alpha es missing-version, Pack fr missing-version"
    And the app "Zebra" should be on version 1, holding its compiled schema
    And the activations of "Zebra" should be "1 from none by editor@curiouslearning.org"

  Scenario: Activation moves the pointer, the app schema, its fetch time and every mirror, records itself, and changes no content version
    Given the app "Zebra" with the versions "1.0.0" and "2.0.0"
    And the content "Pack" in "fr" for "Zebra" with the version "v1" for revision 1 referencing ""
    And the content "Alpha" in "es" for "Zebra" with the version "a1" for revision 1 referencing ""
    When I save the version "v2" of "Pack" for revision 2 referencing ""
    And I save the version "a2" of "Alpha" for revision 2 referencing ""
    And I note every content version and content of "Zebra"
    Then the content "Pack" should mirror "v1" stamped "1.0.0"
    When I activate revision 2 of "Zebra" by "admin@curiouslearning.org" at "2026-10-23T10:00:00.000Z" with the fetch time "2026-10-22T08:00:00.000Z"
    Then the activation should be revision 2 from revision 1 by "admin@curiouslearning.org" at "2026-10-23T10:00:00.000Z"
    And the app "Zebra" should be on version 2, holding its compiled schema
    And the app "Zebra" should have the schema fetch time "2026-10-22T08:00:00.000Z"
    And the app "Zebra" should have been updated at "2026-10-23T10:00:00.000Z"
    And the content "Pack" should mirror "v2" stamped "2.0.0"
    And the content "Alpha" should mirror "a2" stamped "2.0.0"
    And the content "Pack" should be synced
    And every content version of "Zebra" should be as noted, and every content's update time too
    And the activations of "Zebra" should be "2 from 1 by admin@curiouslearning.org, 1 from none by editor@curiouslearning.org"
    When I activate revision 1 of "Zebra" by "admin@curiouslearning.org" at "2026-10-23T11:00:00.000Z"
    Then the activation should be revision 1 from revision 2 by "admin@curiouslearning.org" at "2026-10-23T11:00:00.000Z"
    And every mirror of "Zebra" should be as noted
    And the app "Zebra" should be on version 1, holding its compiled schema
    And the app "Zebra" should have no schema fetch time

  Scenario: A content written for another revision after readiness blocks the activation; an app without contents activates
    Given the app "Zebra" with the versions "1.0.0" and "2.0.0"
    Then the readiness of revision 2 of "Zebra" should be ""
    When I insert the content "Late" in "fr" for "Zebra" with the version "l1" for revision 1 referencing ""
    And I activate revision 2 of "Zebra" by "admin@curiouslearning.org" at "2026-10-23T10:00:00.000Z"
    Then the activation should be blocked by "Late fr missing-version"
    When I delete the content "Late"
    And I activate revision 2 of "Zebra" by "admin@curiouslearning.org" at "2026-10-23T10:00:00.000Z"
    Then the activation should be revision 2 from revision 1 by "admin@curiouslearning.org" at "2026-10-23T10:00:00.000Z"

  Scenario: Activating an unknown app, or a version of another app, is not found
    Given the app "Zebra" with the versions "1.0.0" and "2.0.0"
    When I activate revision 1 of "Feed The Monster" as a version of "Zebra"
    Then the activation should report "not-found"
    When I activate a version of an unknown app
    Then the activation should report "not-found"

  Scenario: The sweep removes versions and references of deleted contents, and versions and activations of deleted apps
    Given the app "Zebra" with the versions "1.0.0" and "2.0.0"
    And the content "Pack" in "fr" for "Zebra" with the version "v1" for revision 1 referencing "grapheme g1 at /a"
    When the previous release deletes the content "Pack" and the app "Zebra"
    And I sweep the orphans
    Then the sweep should have removed 1 content version, 1 reference, 2 schema versions and 1 activation
    And 0 contents should reference "grapheme g1"
    When I sweep the orphans
    Then the sweep should have removed 0 content versions, 0 references, 0 schema versions and 0 activations

  Scenario: An app's change with a schema version stores both, or neither when either is refused (Git Issue #71)
    Given the app "Zebra"
    And the app "Yak"
    And I save the version "1.0.0" of "Zebra" on no base, by "admin@curiouslearning.org" at "2026-10-22T10:00:00.000Z"
    When I rename the app "Zebra" to "Yak" with the version "2.0.0" on base 1
    Then the write should report "taken"
    And the app "Zebra" should have 1 schema version
    When I link the app "Yak" to the engine "ftm"
    And I link the app "Zebra" to the engine "ftm" with the version "2.0.0" on base 1
    Then the write should report "engine-taken"
    And the app "Zebra" should have 1 schema version
    When I rename the app "Zebra" to "Okapi" with the version "2.0.0" on base 2
    Then the write should report a conflict with the latest revision 1
    When I rename an unknown app to "Okapi" with the version "1.0.0" on no base
    Then the write should report "not-found"
    And the app names should be "Feed The Monster, Yak, Zebra"
    When I rename the app "Zebra" to "Okapi" with the version "2.0.0" on base 1
    Then the write should return the app "Okapi"
    And the app "Okapi" should have 2 schema versions
    When I rename the app "Okapi" to "Zebra" with no version
    Then the write should return the app "Zebra"
    And the app "Zebra" should have 2 schema versions
