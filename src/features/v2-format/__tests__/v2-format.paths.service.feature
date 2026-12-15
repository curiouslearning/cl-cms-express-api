Feature: Bucket path rules of the v2 format (spec 026, CLT-202 AC6, AC8)

  Scenario: Every path is built in one place
    Then the index path should be "static/v2/index.json"
    And the language path of "spanish" should be "static/v2/languages/spanish.json"
    And the pack manifest path of "3f1c2a9e-0b7d-4c55-9e0a-1b2c3d4e5f60" should be "static/packs/3f1c2a9e-0b7d-4c55-9e0a-1b2c3d4e5f60/manifest.json"
    And the icon path of "3f1c2a9e-0b7d-4c55-9e0a-1b2c3d4e5f60" should be "static/icons/3f1c2a9e-0b7d-4c55-9e0a-1b2c3d4e5f60.png"

  Scenario Outline: A pack file path keeps sub-folders and drops a leading slash
    Then the pack file path of "pack-1" and "<rel>" should be "<path>"

    Examples:
      | rel                 | path                                      |
      | index.html          | static/packs/pack-1/files/index.html      |
      | /index.html         | static/packs/pack-1/files/index.html      |
      | assets/img/cat.png  | static/packs/pack-1/files/assets/img/cat.png |

  Scenario Outline: An id or code that would leave its folder is refused
    Then building a <kind> path for "<value>" should fail

    Examples:
      | kind          | value |
      | language      |       |
      | language      | a/b   |
      | language      | ..    |
      | language      | Spanish |
      | language      | -es   |
      | pack manifest | .x    |
      | icon          | a b   |
      | pack file     | x:y   |

  Scenario Outline: A pack file path that would leave the pack is refused
    Then building the pack file path of "pack-1" and "<rel>" should fail

    Examples:
      | rel      |
      |          |
      | /        |
      | a/../b   |
      | ./a      |
      | a//b     |
      | a\\b     |
      | ...      |
      | a/.../b  |
      | x?y      |
      | x#y      |

  Scenario Outline: A pack file path with a control character is refused
    Then building the pack file path of "pack-1" and "a/b" with <char> inside should fail

    Examples:
      | char |
      | NUL  |
      | TAB  |
      | LF   |
      | DEL  |
      | NEL  |

  Scenario Outline: Other dots and characters stay allowed in a pack file path
    Then the pack file path of "pack-1" and "<rel>" should be "<path>"

    Examples:
      | rel                 | path                                          |
      | .well-known/a.json  | static/packs/pack-1/files/.well-known/a.json  |
      | a..b/c.d            | static/packs/pack-1/files/a..b/c.d            |
      | img/cat 1 (big).png | static/packs/pack-1/files/img/cat 1 (big).png |

  Scenario Outline: App key and app id
    Then the app key of "<engine>" and "<book>" should be "<key>"
    And the app id of "<engine>", "<book>" and "spanish" should be "<id>"

    Examples:
      | engine | book | key      | id                |
      | ftm    |      | ftm      | ftm::spanish      |
      | crwp   | cat  | crwp:cat | crwp:cat::spanish |

  Scenario Outline: App key and app id refuse parts that are not slugs
    Then building the app id of "<engine>", "<book>" and "<langCode>" should fail naming the <part>

    Examples:
      | engine  | book    | langCode | part          |
      | a:b     |         | x        | engine slug   |
      | (empty) |         | x        | engine slug   |
      | Ftm     |         | spanish  | engine slug   |
      | crwp    | my:cat  | spanish  | book slug     |
      | crwp    | (empty) | spanish  | book slug     |
      | ftm     |         | Spanish  | language code |
      | ftm     |         | (empty)  | language code |

  Scenario: An empty app key is refused
    Then building the app key of "" and no book should fail naming the engine slug

  Scenario Outline: The content store accepts every key the v2 path helpers build (spec 028)
    Then the content key "<key>" should be accepted

    Examples:
      | key                                                                  |
      | static/packs/7c9e6679-7425-40de-944b-e07fc1f90ae7/files/index.html   |
      | static/packs/AbC/files/Sprites/Ñandú 1.png                           |
      | static/icons/AbC.png                                                 |
      | static/ping.txt                                                      |
      | static/v2/index.json                                                 |
      | static/v2/languages/spanish.json                                     |
      | static/packs/pack-1/files/img/cat 1 (big).png                        |
      | static/packs/3f1c2a9e-0b7d-4c55-9e0a-1b2c3d4e5f60/manifest.json      |

  Scenario Outline: The content store refuses keys outside static/ or that break the path rule (spec 028)
    Then the content key "<key>" should be refused

    Examples:
      | key          |
      | packs/x      |
      | static/      |
      | static//x    |
      | static/../x  |
      | static/a\\b  |
      | static/a?b   |
      | static/a#b   |
      | static/./x   |
      | zips/x.zip   |

  Scenario: The content store refuses a control character in a key (spec 028)
    Then the content key "static/a" with TAB inside should be refused

  Scenario: The content store accepts keys up to 1024 bytes in UTF-8 (spec 028)
    Then a content key of 1024 bytes in UTF-8 should be accepted
    And a content key of 1025 bytes in UTF-8 should be refused
