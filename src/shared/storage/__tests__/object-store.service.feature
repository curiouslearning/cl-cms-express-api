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
