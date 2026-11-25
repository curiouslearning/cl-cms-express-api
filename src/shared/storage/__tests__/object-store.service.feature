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

  Scenario Outline: A stream is stored with its size and SHA-256 (spec 028)
    Given a <kind> object store
    When I stream "hello" into "packs/a/files/x.txt" with type "text/plain"
    Then reading "packs/a/files/x.txt" should give the bytes "hello" with type "text/plain"
    And the stored size should be 5
    And the stored checksum should be "sha256:2cf24dba5fb0a30e26e83b2ac5b9e29e1b161e5c1fa7425e73043362938b9824"

    Examples:
      | kind      |
      | in-memory |
      | local     |

  Scenario Outline: A create-only put stores a new key and refuses an existing one, leaving it unchanged (spec 028)
    Given a <kind> object store
    When I <how> "first" into "packs/a/x.txt" with type "text/plain" only if absent
    Then the put should succeed
    When I <how> "second" into "packs/a/x.txt" with type "image/png" only if absent
    Then the put should be refused because the object exists
    And reading "packs/a/x.txt" should give the bytes "first" with type "text/plain"

    Examples:
      | kind      | how       |
      | in-memory | put bytes |
      | in-memory | stream    |
      | local     | put bytes |
      | local     | stream    |

  Scenario Outline: Without options a put overwrites as before (spec 028)
    Given a <kind> object store
    When I store the bytes "first" as "packs/a/x.txt" with type "text/plain"
    And I store the bytes "second" as "packs/a/x.txt" with type "image/png"
    Then reading "packs/a/x.txt" should give the bytes "second" with type "image/png"

    Examples:
      | kind      |
      | in-memory |
      | local     |

  Scenario: The memory store keeps Cache-Control; the local store accepts and ignores it (spec 028)
    Given a in-memory object store
    When I stream "x" into "packs/a/x.txt" with type "text/plain" and Cache-Control "public, max-age=31536000, immutable"
    Then reading "packs/a/x.txt" should report Cache-Control "public, max-age=31536000, immutable"
    Given a local object store
    When I stream "x" into "packs/a/x.txt" with type "text/plain" and Cache-Control "public, max-age=31536000, immutable"
    Then reading "packs/a/x.txt" should give the bytes "x" with type "text/plain"
    And reading "packs/a/x.txt" should report no Cache-Control

  Scenario Outline: A stream that fails halfway stores nothing (spec 028)
    Given a <kind> object store
    When I stream "partial" that then fails into "packs/a/x.txt" with type "text/plain"
    Then the put should fail
    And "packs/a/x.txt" should not exist
    And the store should hold no file for "packs/a/x.txt" and no type sidecar

    Examples:
      | kind      |
      | in-memory |
      | local     |

  Scenario Outline: The local store refuses a create-only put that clashes with a type sidecar (spec 028)
    Given a local object store
    When I put bytes "first" into "<first>" with type "text/plain" only if absent
    And I put bytes "second" into "<second>" with type "text/plain" only if absent
    Then the put should be refused because the object exists
    And reading "<first>" should give the bytes "first" with type "text/plain"

    Examples:
      | first          | second         |
      | packs/x.png    | packs/x.png.type |
      | packs/y.png.type | packs/y.png  |

  Scenario Outline: A store built with its own key rule accepts what it accepts and refuses the rest (spec 028)
    Given a <kind> object store whose keys must start with "static/"
    When I store the bytes "x" as "static/packs/AbC/files/Ñandú 1.png" with type "image/png"
    Then reading "static/packs/AbC/files/Ñandú 1.png" should give the bytes "x" with type "image/png"
    When I store the bytes "x" as "zips/a.zip" with type "application/zip"
    Then the store should refuse the key

    Examples:
      | kind      |
      | in-memory |
      | local     |

  Scenario: A store built without a key rule keeps the strict one (spec 028)
    Given a in-memory object store
    When I store the bytes "x" as "static/packs/AbC/files/a.png" with type "image/png"
    Then the store should refuse the key

  Scenario Outline: Listing a prefix answers its keys, sorted (spec 035)
    Given a <kind> object store
    When I store the bytes "m" as "static/packs/p1/manifest.json" with type "application/json"
    And I store the bytes "b" as "static/packs/p1/files/b/2.png" with type "image/png"
    And I store the bytes "a" as "static/packs/p1/files/a.png" with type "image/png"
    And I store the bytes "o" as "static/packs/p10/manifest.json" with type "application/json"
    And I store the bytes "i" as "static/icons/p1.png" with type "image/png"
    Then listing "static/packs/p1/" should give "static/packs/p1/files/a.png, static/packs/p1/files/b/2.png, static/packs/p1/manifest.json"
    And listing "static/packs/none/" should give nothing
    When I delete "static/packs/p1/files/a.png" twice
    Then listing "static/packs/p1/" should give "static/packs/p1/files/b/2.png, static/packs/p1/manifest.json"

    Examples:
      | kind      |
      | in-memory |
      | local     |
