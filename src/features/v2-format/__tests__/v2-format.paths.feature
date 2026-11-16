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

  Scenario Outline: App key and app id
    Then the app key of "<engine>" and "<book>" should be "<key>"
    And the app id of "<engine>", "<book>" and "spanish" should be "<id>"

    Examples:
      | engine | book | key      | id                |
      | ftm    |      | ftm      | ftm::spanish      |
      | crwp   | cat  | crwp:cat | crwp:cat::spanish |
