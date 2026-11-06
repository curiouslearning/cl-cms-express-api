Feature: Object store
  Blobs (ZIPs, icons) go through one port with an in-memory and a local-directory implementation.

  Scenario Outline: Stored bytes come back with their content type
    Given a <kind> object store
    When I store the bytes "hello" as "zips/a-engine-v1.zip" with type "application/zip"
    Then reading "zips/a-engine-v1.zip" should give the bytes "hello" with type "application/zip"
    And "zips/a-engine-v1.zip" should exist

    Examples:
      | kind      |
      | in-memory |
      | local     |

  Scenario Outline: A temporary file is moved into the store
    Given a <kind> object store
    And a temporary file containing "zipped"
    When I store the temporary file as "zips/b-lang-en-v1.zip" with type "application/zip"
    Then reading "zips/b-lang-en-v1.zip" should give the bytes "zipped" with type "application/zip"
    And the stored size should be 6

    Examples:
      | kind      |
      | in-memory |
      | local     |

  Scenario Outline: A put reports a SHA-256 checksum of the stored bytes (spec 019)
    Given a <kind> object store
    And a temporary file containing "hello"
    When I store the bytes "hello" as "words/w1/audio.mp3" with type "audio/mpeg"
    Then the stored checksum should be "sha256:2cf24dba5fb0a30e26e83b2ac5b9e29e1b161e5c1fa7425e73043362938b9824"
    When I store the bytes "hello!" as "words/w1/audio.mp3" with type "audio/mpeg"
    Then the stored checksum should be "sha256:ce06092fb948d9ffac7d1a376e404b26b7575bcc11ee05a4615fef4fec3a308b"
    When I store the temporary file as "words/w2/audio.mp3" with type "audio/mpeg"
    Then the stored checksum should be "sha256:2cf24dba5fb0a30e26e83b2ac5b9e29e1b161e5c1fa7425e73043362938b9824"

    Examples:
      | kind      |
      | in-memory |
      | local     |

  Scenario Outline: Deleting is idempotent
    Given a <kind> object store
    When I store the bytes "x" as "icons/a.png" with type "image/png"
    And I delete "icons/a.png" twice
    Then "icons/a.png" should not exist

    Examples:
      | kind      |
      | in-memory |
      | local     |

  Scenario Outline: Keys that could escape the store are refused
    Given a local object store
    When I store the bytes "x" as "<key>" with type "text/plain"
    Then the store should refuse the key

    Examples:
      | key            |
      | ../outside.txt |
      | /etc/passwd    |
      | zips/../../x   |
      | Zips/Upper.zip |

  Scenario: Seed objects are written once
    Given a local object store seeded with "seed/one.txt" containing "first"
    When I store the bytes "changed" as "seed/one.txt" with type "text/plain"
    And the local object store is opened again with the same seed
    Then reading "seed/one.txt" should give the bytes "changed" with type "text/plain"

  Scenario: An unknown key reads as missing
    Given a in-memory object store
    Then reading "zips/missing.zip" should give nothing

  Scenario: Deleting from the local store removes the folders it leaves empty, up to the store root (spec 009)
    Given a local object store
    When I store the bytes "a" as "graphemes/g1/sounds/s1/audio.mp3" with type "audio/mpeg"
    And I store the bytes "b" as "graphemes/g1/image.png" with type "image/png"
    And I store the bytes "c" as "words/w1/audio.mp3" with type "audio/mpeg"
    And I delete "graphemes/g1/sounds/s1/audio.mp3" twice
    And I delete "words/w1/audio.mp3" twice
    Then the store folder "graphemes/g1/sounds" should be gone
    And the store folder "words" should be gone
    And the store folder "graphemes/g1" should remain
    And the store root should remain
