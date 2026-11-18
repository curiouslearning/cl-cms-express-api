Feature: Pack extraction into the content store (spec 028, contracts/extract-pack.md)
  extractPack streams a ZIP's files into static/packs/<id>/files/, applies the POC rewrites, writes the validated
  manifest.json last and removes everything it wrote when anything fails. storePackIcon copies a language icon.

  Background:
    Given a content store holding "static/ping.txt" and another pack's file "static/packs/other/files/a.png"

  Scenario: A two-tier engine ZIP becomes a pack
    Given the two-tier engine ZIP
    When it is extracted as item "pack-1" version 3
    Then every kept file should be stored under "static/packs/pack-1/files/"
    And "index.html" and "feedTheMonster.js" should be stored rewritten and "assets/x.png" unchanged
    And the manifest "static/packs/pack-1/manifest.json" should pass the spec 026 validator
    And the manifest should have indexRel "index.html", patchVersion "2", version 3 and files sorted by path
    And each manifest file should match the stored bytes, and totalBytes their sum
    And the result keys should be the files and then the manifest
    And the folder entry "lang/" should not be stored

  Scenario: A book core ZIP finds its entry page in a folder
    Given a ZIP with "book/index.html" holding "<script src=\"/static/js/main.js\"></script>" and "static/js/main.js" holding "x.publicPath='/'"
    When it is extracted as item "core-1" version 1
    Then the manifest should have indexRel "book/index.html"
    And the stored "static/js/main.js" should be "x.publicPath='./'"

  Scenario: A language ZIP without index.html has an empty indexRel and a valid manifest
    Given a ZIP with "strings.json" holding "{}" and "audio/a.mp3" holding "ID3"
    When it is extracted as item "lang-1" version 1
    Then the manifest should have indexRel ""
    And the manifest "static/packs/lang-1/manifest.json" should pass the spec 026 validator

  Scenario: Every object gets its Content-Type and the immutable Cache-Control
    Given the two-tier engine ZIP
    When it is extracted as item "pack-1" version 1
    Then "static/packs/pack-1/files/index.html" should be typed "text/html; charset=utf-8" with the immutable Cache-Control
    And "static/packs/pack-1/files/assets/x.png" should be typed "image/png" with the immutable Cache-Control
    And "static/packs/pack-1/manifest.json" should be typed "application/json" with the immutable Cache-Control

  Scenario: The manifest is the last write
    Given the two-tier engine ZIP
    And the store records its writes
    When it is extracted as item "pack-1" version 1
    Then the last recorded write should be "static/packs/pack-1/manifest.json"

  Scenario Outline: At most 16 writes at once, or the given number
    Given a ZIP of 40 files
    And the store holds every write until 40 have started or the peak stops growing
    When it is extracted as item "pack-1" version 1 with <slots> write slots
    Then at most <peak> writes should have been in flight at once

    Examples:
      | slots   | peak |
      | default | 16   |
      | 2       | 2    |

  Scenario: At most 2 rewritten files are held at once, and other files are streamed
    Given a ZIP of 5 big root JS bundles and 3 images
    And the store holds every write until 40 have started or the peak stops growing
    When it is extracted as item "pack-1" version 1
    Then at most 2 byte writes should have been in flight at once
    And the 3 images should have been streamed, never written as bytes

  Scenario: Folders, OS clutter and 0-byte files are not stored or listed
    Given a ZIP with "a.txt" holding "a", "img/", "__MACOSX/._a.txt", "x/.DS_Store", "Thumbs.db" and an empty "empty.txt"
    When it is extracted as item "pack-1" version 1
    Then the manifest should list only "a.txt"
    And the skipped empty files should be "empty.txt"
    And a debug line should name "empty.txt"

  Scenario: Upper case, spaces and non-ASCII names are stored and listed as they are
    Given a ZIP with "Sprites/Ñandú 1.PNG" holding "png" and "Big File.txt" holding "t"
    When it is extracted as item "AbC" version 1
    Then the manifest should list only "Big File.txt, Sprites/Ñandú 1.PNG"
    And "static/packs/AbC/files/Sprites/Ñandú 1.PNG" should be stored

  Scenario Outline: A refused ZIP writes nothing at all
    Given the refused ZIP "<zip>"
    And the store records its writes
    When it is extracted as item "pack-1" version 1 with the limits <limits>
    Then it should fail with a PackEntryError saying "<message>"
    And no write should have been attempted
    And the store should hold only what it held before

    Examples:
      | zip           | limits           | message                                                                         |
      | zip-slip      | default          | ZIP entry "../evil.js" points outside the pack. Remove it and upload again.     |
      | backslash     | default          | ZIP entry "a\b.png": file names can't contain \ ? # or control characters.      |
      | symlink       | default          | ZIP entry "link" is a shortcut (symbolic link). Replace it with the real file.  |
      | duplicate     | default          | ZIP entry "a.png" appears twice. Make the ZIP again.                            |
      | case clash    | default          | Two files differ only by upper/lower case: "Img/A.png" and "img/a.png". Rename one and upload again. |
      | three files   | 2 files, 100 bytes | The ZIP has 3 files; the limit is 2 (setting PACK_MAX_FILES).                 |
      | three files   | 9 files, 5 bytes | The ZIP unpacks to 6 bytes; the limit is 5 bytes (setting PACK_MAX_BYTES).      |
      | only clutter  | default          | The ZIP has no files to install.                                                |
      | not a zip     | default          | The ZIP cannot be read. Make the ZIP again.                                     |

  Scenario: A damaged entry fails its checksum and the pack is cleaned up
    Given a stored ZIP with "a.txt" holding "aaaa", "b.txt" holding "hello world" damaged to "hellO world"
    When it is extracted as item "pack-1" version 1
    Then it should fail with a PackEntryError saying "The ZIP is damaged ("b.txt" fails its checksum). Make the ZIP again."
    And the store should hold only what it held before

  Scenario: An object already at a key is not changed and not deleted
    Given the two-tier engine ZIP
    And the store already holds "static/packs/pack-1/files/assets/x.png" with "theirs"
    When it is extracted as item "pack-1" version 1
    Then it should fail with a PackConflictError
    And "static/packs/pack-1/files/assets/x.png" should still hold "theirs"
    And no other key under "static/packs/pack-1/" should remain

  Scenario: A write failure halfway removes everything this call wrote
    Given a ZIP of 10 files
    And the store fails its 5th write
    When it is extracted as item "pack-1" version 1 with 2 write slots
    Then it should fail with a PackStoreError naming a ZIP entry
    And the store should hold only what it held before
    And no write should land after the extraction failed
    And the failed key should have been deleted

  Scenario: Rewritten files waiting for a buffer start no write once another write failed (QA D1)
    Given a ZIP of 6 big root JS bundles and 1 images
    And the store fails its first streamed write
    When it is extracted as item "pack-1" version 1
    Then it should fail with a PackStoreError
    And no write should have started after the failed one
    And the store should hold only what it held before

  Scenario: An entry opened while another write fails is dropped, streamed or rewritten (QA D1)
    Given a ZIP with "a.png", "b.png" and "app.js" where opening "b.png" and "app.js" waits for the failed write
    And the store fails its first streamed write
    When it is extracted as item "pack-1" version 1 through the holding ZIP reader
    Then it should fail with a PackStoreError
    And only "static/packs/pack-1/files/a.png" should have been written to
    And the store should hold only what it held before

  Scenario: Clean-up deletes the manifest first and waits for it
    Given a ZIP of 40 files
    And the store fails the manifest write and records its deletes
    When it is extracted as item "pack-1" version 1
    Then it should fail with a PackStoreError
    And the first delete should be "static/packs/pack-1/manifest.json", finished before any other delete started
    And at most 16 deletes should have been in flight at once
    And the store should hold only what it held before

  Scenario: A delete that fails during clean-up is logged and the first error is still thrown
    Given a ZIP of 3 files
    And the store fails its 3rd write and fails to delete "static/packs/pack-1/files/f00.bin"
    When it is extracted as item "pack-1" version 1 with 1 write slots
    Then it should fail with a PackStoreError
    And a warning should name the key "static/packs/pack-1/files/f00.bin"

  Scenario: A store that reports a wrong checksum fails the write
    Given the two-tier engine ZIP
    And the store reports a wrong checksum
    When it is extracted as item "pack-1" version 1
    Then it should fail with a PackStoreError
    And the store should hold only what it held before

  Scenario: A stop signal stops new writes, waits for the ones in flight and cleans up
    Given a ZIP of 10 files
    When it is extracted as item "pack-1" version 1 with 1 write slots and the stop signal fires once 3 writes have started
    Then it should fail with a PackAbortedError
    And exactly 3 writes should have started
    And the store should hold only what it held before

  Scenario Outline: The ZIP is closed in every case
    Given the "<case>" extraction case
    When it is extracted as item "pack-1" version 1 through a watched ZIP reader
    Then the ZIP reader should have been closed

    Examples:
      | case          |
      | success       |
      | refused entry |
      | write failure |
      | conflict      |

  Scenario: The result reports the duration from the clock
    Given the two-tier engine ZIP
    And a clock that moves 1250 ms during the extraction
    When it is extracted as item "pack-1" version 1
    Then the duration should be 1250 ms

  Scenario: A language icon is copied to the content store
    Given an icon PNG
    When the icon is stored for item "lang-1"
    Then "static/icons/lang-1.png" should hold the icon's bytes typed "image/png" with the immutable Cache-Control
    And the icon result should report its size and SHA-256

  Scenario: An existing icon is a conflict, a failing store a store error
    Given an icon PNG
    And the store already holds "static/icons/lang-1.png" with "theirs"
    When the icon is stored for item "lang-1"
    Then it should fail with a PackConflictError
    And "static/icons/lang-1.png" should still hold "theirs"
    Given the store fails its next write
    When the icon is stored for item "lang-2"
    Then it should fail with a PackStoreError
    Given the store reports a wrong checksum
    When the icon is stored for item "lang-3"
    Then it should fail with a PackStoreError

  Scenario: The local driver stores the same files on disk, and refuses a case clash before writing
    Given a local content store in a temporary folder
    And the two-tier engine ZIP
    When it is extracted as item "pack-1" version 1
    Then every kept file should be on disk under "static/packs/pack-1/files/"
    Given the refused ZIP "case clash"
    When it is extracted as item "pack-2" version 1 with the limits default
    Then it should fail with a PackEntryError saying "Two files differ only by upper/lower case: "Img/A.png" and "img/a.png". Rename one and upload again."
    And the folder "static/packs/pack-2" should not exist
