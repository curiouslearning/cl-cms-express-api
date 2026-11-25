Feature: Pack backfill (spec 034, CLT-205)
  backfillPacks gives content items uploaded before spec 028 the public pack, icon and row values a new upload gets,
  with spec 028's extractPack and storePackIcon. Each step runs only when it is missing, so it can run again; a dry run
  only reports. Fixture ids are written by their last two digits ("03" is c0000000-0000-4000-8000-000000000003).

  Background:
    Given the fixture content items, none extracted, with their stored ZIPs and icons
    And a content store holding only "static/ping.txt"

  Scenario: A real run gives every item its pack, icon and row values, as an upload of the same files would
    When the backfill runs
    Then every item should be reported "done"
    And every item's pack should equal spec 028's extraction of its stored ZIP with its id and version
    And every item's row should record its pack's total bytes and file count
    And every language item should have its stored icon at its public icon path, with its size and SHA-256 on the row
    And the engine and core items should have no public icon and no icon values
    And the uploads store and every other column of every row should be unchanged
    And "static/ping.txt" should still be in the content store
    And the report should end with "done: 13, skipped: 0, failed: 0, missing: 0"
    And the report should mention "<03> lang ftm/en v1: done (extracted the pack, copied the icon, set the row)"
    And the report should mention "<01> engine ftm v1: done (extracted the pack, set the row)"
    And the report should mention "<08> core crwp/the-cat v1: done (extracted the pack, set the row)"
    And the backfill should not need attention

  Scenario: A second run skips every item and writes nothing
    Given the backfill ran
    And I remember the content store and the rows
    When the backfill runs
    Then every item should be reported "skipped"
    And the content store and the rows should be as remembered
    And the content store should have had no write and no delete
    And the report should mention "<03> lang ftm/en v1: skipped (already complete)"
    And the report should end with "done: 0, skipped: 13, failed: 0, missing: 0"

  Scenario: A half-written pack is cleaned and extracted again
    Given the item "03" has a half-written pack: its files without its manifest, one of them with other bytes
    When the backfill runs
    Then the item "03" should be reported "done"
    And the report should mention "<03> lang ftm/en v1: done (cleaned a half-written pack, extracted the pack, copied the icon, set the row)"
    And every item's pack should equal spec 028's extraction of its stored ZIP with its id and version
    And "static/ping.txt" should still be in the content store

  Scenario: A complete pack whose row has no values gets them from its stored manifest, without a rewrite
    Given the item "01" has a complete pack in the content store
    When the backfill runs
    Then the report should mention "<01> engine ftm v1: done (set the row)"
    And nothing should have been written or deleted under the pack of "01"
    And every item's row should record its pack's total bytes and file count

  Scenario: A complete pack with its row values but no public icon gets the icon
    Given the item "03" has a complete pack in the content store
    And the row of "03" records its pack values
    When the backfill runs
    Then the report should mention "<03> lang ftm/en v1: done (copied the icon, set the row)"
    And every language item should have its stored icon at its public icon path, with its size and SHA-256 on the row

  Scenario: A public icon that exists gives the row its icon values and is not written again
    Given the backfill ran
    And the row of "03" has no icon values
    When the backfill runs
    Then the report should mention "<03> lang ftm/en v1: done (set the row)"
    And the content store should have had no write and no delete
    And every language item should have its stored icon at its public icon path, with its size and SHA-256 on the row

  Scenario: An item whose stored ZIP is missing is reported, gets nothing, and the run goes on
    Given the stored ZIP of "07" is gone
    When the backfill runs
    Then the item "07" should be reported "missing"
    And the report should mention "<07> engine crwp v1: missing: the stored ZIP \"<zip 07>\" is not in the uploads store"
    And nothing should have been written or deleted under the pack of "07"
    And the row of "07" should have no pack values
    And the report should end with "done: 12, skipped: 0, failed: 0, missing: 1"
    And the backfill should need attention

  Scenario: An item whose stored icon is missing is reported and gets nothing
    Given the stored icon of "03" is gone
    When the backfill runs
    Then the report should mention "<03> lang ftm/en v1: missing: the stored icon \"<icon 03>\" is not in the uploads store"
    And nothing should have been written or deleted under the pack of "03"
    And the row of "03" should have no pack values

  Scenario: A stored ZIP the extraction refuses fails with spec 028's message and leaves nothing behind
    Given the stored ZIP of "01" holds "Img/A.png" and "img/a.png"
    When the backfill runs
    Then the item "01" should be reported "failed"
    And the report should mention "<01> engine ftm v1: failed: Two files differ only by upper/lower case"
    And nothing should be stored under the pack of "01"
    And the row of "01" should have no pack values
    And the backfill should need attention

  Scenario: A content store that fails a write fails that item only, and its pack is removed
    Given the content store fails every write under the pack of "02"
    When the backfill runs
    Then the item "02" should be reported "failed"
    And the report should mention "<02> engine ftm v2: failed: Could not store"
    And nothing should be stored under the pack of "02"
    And the report should end with "done: 12, skipped: 0, failed: 1, missing: 0"

  Scenario: A stored manifest that is not valid fails the item and is left as it is
    Given the item "01" has a manifest "not json" in the content store
    When the backfill runs
    Then the report should mention "<01> engine ftm v1: failed: the stored manifest.json is missing, not valid, or not this item's (id and version); it was left as it is"
    And the manifest of "01" should still be "not json"

  Scenario: Files that are still there after cleaning fail the item
    Given every extraction is refused because files already exist
    When the backfill runs
    Then the report should mention "<01> engine ftm v1: failed: the content store still holds files of this pack after cleaning it"

  Scenario: Language packs without an icon are backfilled and listed
    Given a language item "t-noicon" of "ftm" "xx" version 1 without an icon, with its stored ZIP
    When the backfill runs
    Then the item "t-noicon" should be reported "done"
    And the report should mention "t-noicon lang ftm/xx v1: done (extracted the pack, set the row)"
    And the report should mention "language packs with no icon (the app list hides them until they get one): 1"
    And the report should mention "  t-noicon lang ftm/xx v1"
    And the item "t-noicon" should have no public icon

  Scenario: A dry run writes nothing and says what a real run would do
    Given the item "01" has a complete pack in the content store
    And the row of "01" records its pack values
    And the stored ZIP of "07" is gone
    And I remember the content store and the rows
    When the backfill runs as a dry run
    Then the content store and the rows should be as remembered
    And the content store should have had no write and no delete
    And the report should start with "dry run: nothing is written"
    And the report should mention "<01> engine ftm v1: skipped (already complete)"
    And the report should mention "<02> engine ftm v2: would extract the pack, set the row"
    And the report should mention "<03> lang ftm/en v1: would extract the pack, copy the icon, set the row"
    And the report should mention "<07> engine crwp v1: missing: the stored ZIP"
    And the report should end with "would do: 11, skipped: 1, failed: 0, missing: 1"

  Scenario: A dry run plans only the steps the real run takes, and checks a stored manifest it would use (T010)
    Given the row of "02" records pack bytes 5 and 1 files
    And the item "01" has a manifest "not json" in the content store
    When the backfill runs as a dry run
    Then the report should have the line "<02> engine ftm v2: would extract the pack"
    And the report should mention "<01> engine ftm v1: failed: the stored manifest.json is missing, not valid"

  Scenario: Row values that differ from the new pack fail the item and the row is left as it is (T010)
    Given the row of "02" records pack bytes 5 and 1 files
    When the backfill runs
    Then the report should mention "<02> engine ftm v2: failed: the row's packBytes (5) differs from the content store's"
    And the row of "02" should still record pack bytes 5 and 1 files

  Scenario: A stored manifest of another item is not used (T010)
    Given the item "01" has the manifest of the item "02" in the content store
    When the backfill runs
    Then the report should mention "<01> engine ftm v1: failed: the stored manifest.json is missing, not valid, or not this item's"
    And the row of "01" should have no pack values

  Scenario: An icon write the store reports wrongly is removed again (T010)
    Given the content store reports a wrong checksum for the icon of "03"
    When the backfill runs
    Then the report should mention "<03> lang ftm/en v1: failed: Could not store the icon"
    And the item "03" should have no public icon

  Scenario: An item deleted while the backfill runs is reported (T010)
    Given the item "05" is deleted while the backfill runs
    When the backfill runs
    Then the report should mention "<05> lang ftm/fr v1: failed: the item was deleted while the backfill ran"

  Scenario: A delete that fails while cleaning a half-written pack is logged (T010)
    Given the item "03" has a half-written pack: its files without its manifest, one of them with other bytes
    And the content store fails every delete under the pack of "03"
    When the backfill runs
    Then the report should mention "<03> lang ftm/en v1: failed: the content store still holds files of this pack after cleaning it"
    And a warning "could not delete an object while cleaning up a failed upload" should have been logged
