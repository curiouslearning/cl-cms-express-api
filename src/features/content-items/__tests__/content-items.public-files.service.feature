Feature: Deleting a version's public files (spec 035, CLT-213 FR-012)
  A version's public files are its pack folder static/packs/<id>/ (found by listing the prefix) and its icon
  static/icons/<id>.png. The manifest goes first, so Publish's existence check sees the pack as missing at once.

  Scenario: The manifest goes first, then the rest of the folder, then the icon
    Given a content store holding a pack "p-1" with 3 files and its icon, and a pack "p-10"
    When the public files of "p-1" are deleted
    Then the answer should be that every file is gone
    And the first delete should have been "static/packs/p-1/manifest.json" and the last "static/icons/p-1.png"
    And the content store should hold only the pack "p-10"

  Scenario: A version without public files is fine
    Given a content store holding a pack "p-10"
    When the public files of "p-1" are deleted
    Then the answer should be that every file is gone

  Scenario: A file that cannot be deleted is logged and the answer says so
    Given a content store holding a pack "p-1" with 3 files and its icon, and a pack "p-10"
    And the content store fails to delete "static/packs/p-1/files/2.png"
    When the public files of "p-1" are deleted
    Then the answer should be that some files remain
    And a warning should name the key "static/packs/p-1/files/2.png"
    And the content store should not hold "static/packs/p-1/files/1.png"

  Scenario: When the manifest cannot be deleted, nothing else is
    Given a content store holding a pack "p-1" with 3 files and its icon, and a pack "p-10"
    And the content store fails to delete "static/packs/p-1/manifest.json"
    When the public files of "p-1" are deleted
    Then the answer should be that some files remain
    And the content store should still hold "static/packs/p-1/files/1.png"

  Scenario: When the folder cannot be listed, nothing is deleted
    Given a content store holding a pack "p-1" with 3 files and its icon, and a pack "p-10"
    And the content store fails to list
    When the public files of "p-1" are deleted
    Then the answer should be that some files remain
    And a warning should name the key "static/packs/p-1/"
    And the content store should still hold "static/icons/p-1.png"
