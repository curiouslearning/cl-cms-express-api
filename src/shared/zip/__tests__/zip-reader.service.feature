Feature: ZIP reader
  Reads a ZIP on disk by random access: the central directory first, then each entry streamed on its own and checked
  against its CRC32 (spec 028, research R6). Nothing is extracted to disk.

  Scenario: The central directory lists every entry with its size and CRC32, and each entry streams its bytes
    Given a ZIP with the entries:
      | name       | data         |
      | index.html | <h1>hi</h1>  |
      | js/app.js  | let a = 1;   |
      | img/       |              |
      | img/a.png  | PNGDATA      |
    When I open the ZIP and list its entries
    Then the entries should be, in order:
      | name       | size |
      | index.html | 11   |
      | js/app.js  | 10   |
      | img/       | 0    |
      | img/a.png  | 7    |
    And each entry's CRC32 should match its data
    And streaming each file entry should give its exact bytes

  Scenario: Two entries stream at the same time
    Given a ZIP with the entries:
      | name  | data      |
      | a.txt | aaaaaaaaa |
      | b.txt | bbbbbbbbb |
    When I open the ZIP and list its entries
    Then opening "a.txt" and "b.txt" at once should give "aaaaaaaaa" and "bbbbbbbbb"

  Scenario: A symbolic link entry is reported as one
    Given a ZIP with a symbolic link "link" to "target.txt" and a file "target.txt"
    When I open the ZIP and list its entries
    Then the entry "link" should be a symbolic link
    And the entry "target.txt" should not be a symbolic link

  Scenario: A UTF-8 name is decoded
    Given a ZIP with the entries:
      | name        | data |
      | Ñandú/ä.png | x    |
    When I open the ZIP and list its entries
    Then the entries should be, in order:
      | name        | size |
      | Ñandú/ä.png | 1    |

  Scenario Outline: A name that could escape the folder fails the whole archive, naming the entry
    Given a ZIP with an entry named "<name>" written as "<placeholder>"
    When I open the ZIP and list its entries
    Then the reader should refuse the entry "<name>" because "<reason>"

    Examples:
      | name       | placeholder | reason    |
      | a\b.png    | a_b.png     | backslash |
      | ../evil.js | __/evil.js  | parent    |
      | /abs.js    | _abs.js     | absolute  |
      | C:x        | C_x         | absolute  |

  Scenario: An entry whose data does not match its CRC32 fails while streaming
    Given a stored ZIP whose entry "a.txt" holds "hello world" corrupted to "hellO world"
    When I open the ZIP and list its entries
    Then streaming "a.txt" should fail with a read error naming "a.txt" as a checksum error

  Scenario: An encrypted entry is reported and cannot be streamed
    Given an encrypted ZIP with the entry "secret.txt"
    When I open the ZIP and list its entries
    Then the entry "secret.txt" should be encrypted
    And streaming "secret.txt" should fail with a read error naming "secret.txt"

  Scenario: A truncated file cannot be read
    Given a ZIP cut in half
    When I open the ZIP
    Then the reader should fail with a read error

  Scenario: Closing the reader releases the file
    Given a ZIP with the entries:
      | name  | data |
      | a.txt | a    |
    When I open the ZIP and list its entries
    And I stream "a.txt" to the end and close the reader
    Then the ZIP file should no longer be open
