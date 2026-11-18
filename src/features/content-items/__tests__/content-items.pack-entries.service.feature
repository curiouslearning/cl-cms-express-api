Feature: Which ZIP entries become pack files (spec 028 FR-005..FR-007, FR-009, FR-019)
  Every entry is classified from the ZIP's central directory before anything is written: kept, skipped (folders, OS
  clutter, 0-byte files) or refused with a message that tells the editor what to fix.

  Scenario Outline: One entry is kept, skipped or refused
    Then the entry "<name>" of <size> bytes<flags> should be <outcome>

    Examples:
      | name                 | size | flags          | outcome                                                                                              |
      | img/                 | 0    |                | skipped                                                                                              |
      | __MACOSX/._a.png     | 10   |                | skipped                                                                                              |
      | a/.DS_Store          | 10   |                | skipped                                                                                              |
      | Thumbs.db            | 10   |                | skipped                                                                                              |
      | empty.txt            | 0    |                | skipped                                                                                              |
      | link                 | 10   | , a symlink    | refused with "ZIP entry \"link\" is a shortcut (symbolic link). Replace it with the real file."       |
      | empty-link           | 0    | , a symlink    | refused with "ZIP entry \"empty-link\" is a shortcut (symbolic link). Replace it with the real file." |
      | secret.txt           | 10   | , encrypted    | refused with "ZIP entry \"secret.txt\" is password-protected. Make the ZIP without a password."       |
      | a//b                 | 10   |                | refused with "ZIP entry \"a//b\": a folder or file name is empty or only dots. Rename it and upload again." |
      | ./a                  | 10   |                | refused with "ZIP entry \"./a\": a folder or file name is empty or only dots. Rename it and upload again."  |
      | ...                  | 10   |                | refused with "ZIP entry \"...\": a folder or file name is empty or only dots. Rename it and upload again."  |
      | a?b                  | 10   |                | refused with "ZIP entry \"a?b\": file names can't contain \\ ? # or control characters."              |
      | a#b                  | 10   |                | refused with "ZIP entry \"a#b\": file names can't contain \\ ? # or control characters."              |
      | Sprites/Ñandú 1.PNG  | 10   |                | kept                                                                                                 |
      | jquery..min.js       | 10   |                | kept                                                                                                 |

  Scenario: A control character in a name is refused
    Then the entry "a<TAB>b" of 10 bytes should be refused with "ZIP entry \"a<TAB>b\": file names can't contain \\ ? # or control characters."

  Scenario: Folder and file names are at most 255 bytes, content keys at most 1024
    Then an entry with a name part of 255 bytes should be kept
    And an entry with a name part of 256 bytes should be refused saying "longer than 255 bytes"
    And an entry whose content key would be 1024 bytes should be kept
    And an entry whose content key would be 1025 bytes should be refused saying "the path is too long"

  Scenario: The same name twice is refused
    When the entries "a.png, b.png, a.png" are classified
    Then they should be refused with "ZIP entry \"a.png\" appears twice. Make the ZIP again."

  Scenario Outline: Names that differ only by upper/lower case or Unicode form are refused
    When the entries "<names>" are classified
    Then they should be <outcome>

    Examples:
      | names                     | outcome                                                                                                          |
      | Img/A.png, img/a.png      | refused with "Two files differ only by upper/lower case: \"Img/A.png\" and \"img/a.png\". Rename one and upload again." |
      | <NFC é>.png, <NFD é>.png  | refused with "Two files have the same name in different Unicode forms: \"<NFC é>.png\". Rename one and upload again." |
      | <NFC É>.png, <NFD é>.png  | refused with "Two files differ only by upper/lower case: \"<NFC É>.png\" and \"<NFD é>.png\". Rename one and upload again." |
      | a.png, b.png              | kept as "a.png, b.png"                                                                                           |

  Scenario Outline: A name that is both a file and a folder is refused, in any case or Unicode form (QA D2)
    When the entries "<names>" are classified
    Then they should be <outcome>

    Examples:
      | names                    | outcome                                                                                       |
      | a, a/b.png               | refused with "\"a\" is both a file and a folder in the ZIP. Rename one and upload again."      |
      | x/y/b.png, x/Y           | refused with "\"x/Y\" is both a file and a folder in the ZIP. Rename one and upload again."    |
      | Img, img/a.png           | refused with "\"Img\" is both a file and a folder in the ZIP. Rename one and upload again."    |
      | ab, a/b.png, a.png       | kept as "ab, a/b.png, a.png"                                                                  |

  Scenario Outline: The file count and unpacked size limits
    Given the limits of <maxFiles> files and <maxBytes> bytes
    When the entries "<names>" of <size> bytes each are classified
    Then they should be <outcome>

    Examples:
      | maxFiles | maxBytes | names                         | size | outcome                                                                                       |
      | 3        | 100      | a, b, c, d                    | 1    | refused with "The ZIP has 4 files; the limit is 3 (setting PACK_MAX_FILES)."                   |
      | 3        | 100      | a, b, c                       | 1    | kept as "a, b, c"                                                                             |
      | 3        | 100      | a, b, img/, __MACOSX/x, e     | 1    | kept as "a, b, e"                                                                             |
      | 3        | 100      | a, b                          | 50   | kept as "a, b"                                                                                |
      | 3        | 101      | a, b, c                       | 34   | refused with "The ZIP unpacks to 102 bytes; the limit is 101 bytes (setting PACK_MAX_BYTES)."  |
      | 3        | 100      | a, b                          | 0    | refused with "The ZIP has no files to install."                                               |

  Scenario: Big numbers are grouped and sizes shown in MiB
    Given the limits of 2000 files and 314572800 bytes
    When 2450 entries of 1 byte each are classified
    Then they should be refused with "The ZIP has 2 450 files; the limit is 2 000 (setting PACK_MAX_FILES)."
    When 2 entries of 216006656 bytes each are classified
    Then they should be refused with "The ZIP unpacks to 412 MiB; the limit is 300 MiB (setting PACK_MAX_BYTES)."

  Scenario: The default limits are 2000 files and 300 MiB
    Then the default limits should be 2000 files and 314572800 bytes

  Scenario: Only clutter is not a pack
    When the entries "img/, __MACOSX/a, .DS_Store" are classified
    Then they should be refused with "The ZIP has no files to install."

  Scenario: Skipped 0-byte files are reported
    When the entries "a.txt, empty.txt" of sizes "3, 0" are classified
    Then they should be kept as "a.txt"
    And the skipped empty files should be "empty.txt"

  Scenario Outline: The Content-Type comes from the extension, in any case
    Then the content type of "<path>" should be "<type>"

    Examples:
      | path               | type                           |
      | index.html         | text/html; charset=utf-8       |
      | a/b.HTM            | text/html; charset=utf-8       |
      | main.js            | text/javascript; charset=utf-8 |
      | m.mjs              | text/javascript; charset=utf-8 |
      | s.css              | text/css; charset=utf-8        |
      | d.json             | application/json               |
      | d.js.map           | application/json               |
      | r.txt              | text/plain; charset=utf-8      |
      | i.PNG              | image/png                      |
      | i.jpg              | image/jpeg                     |
      | i.jpeg             | image/jpeg                     |
      | i.webp             | image/webp                     |
      | i.gif              | image/gif                      |
      | i.svg              | image/svg+xml                  |
      | favicon.ico        | image/x-icon                   |
      | a.mp3              | audio/mpeg                     |
      | a.ogg              | audio/ogg                      |
      | a.wav              | audio/wav                      |
      | a.m4a              | audio/mp4                      |
      | a.webm             | audio/webm                     |
      | v.mp4              | video/mp4                      |
      | w.wasm             | application/wasm               |
      | anim.riv           | application/octet-stream       |
      | f.woff             | font/woff                      |
      | f.woff2            | font/woff2                     |
      | f.ttf              | font/ttf                       |
      | f.otf              | font/otf                       |
      | x.xml              | application/xml                |
      | data.bin           | application/octet-stream       |
      | Makefile           | application/octet-stream       |
      | .htaccess          | application/octet-stream       |

  Scenario: Every stored object is immutable
    Then the pack Cache-Control should be "public, max-age=31536000, immutable"

  Scenario Outline: A long entry name is shortened in the message, keeping its start and end (QA D5)
    Then the refusal of an entry whose <part> is too long should show at most 80 characters of its name, with "…" in the middle

    Examples:
      | part        |
      | name part   |
      | content key |

  Scenario: A short entry name is shown whole
    Then the name "img/cat.png" should be shown as "img/cat.png"
