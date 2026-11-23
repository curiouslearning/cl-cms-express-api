Feature: The v2 files follow their JSON Schema (spec 026, CLT-202 AC1-AC5, AC7, AC9-AC12)

  Scenario Outline: The checked-in examples pass their schema
    Given the example "<example>"
    Then it should be a valid <kind>

    Examples:
      | example                 | kind          |
      | index.json              | index         |
      | languages/spanish.json  | language file |
      | languages/arabic.json   | language file |
      | packs/manifest.json     | pack manifest |

  Scenario: The examples cover a two-tier app, a three-tier book app and an RTL language
    Given the example "languages/spanish.json"
    Then the app "ftm::spanish" should have the packs "engine,lang" and no book
    And the app "crwp:my-family::spanish" should have the packs "engine,core,lang" and the book "my-family"
    Given the example "index.json"
    Then the language "arabic" should be "rtl"

  Scenario Outline: A missing required field is named
    Given the example "<example>"
    When the field "<field>" is removed
    Then validating it as a <kind> should fail at "<at>" naming "<name>"

    Examples:
      | example                | kind          | field                  | at              | name          |
      | index.json             | index         | /languages             | /               | languages     |
      | index.json             | index         | /publishedAt           | /               | publishedAt   |
      | index.json             | index         | /languages/0/appCount  | /languages/0    | appCount      |
      | languages/spanish.json | language file | /apps/0/title          | /apps/0         | title         |
      | languages/spanish.json | language file | /apps/0/icon           | /apps/0         | icon          |
      | languages/spanish.json | language file | /apps/1/book           | /apps/1         | book          |
      | languages/spanish.json | language file | /apps/0/icon/sha256    | /apps/0/icon    | sha256        |
      | languages/spanish.json | language file | /apps/0/packs/1/size   | /apps/0/packs/1 | size          |
      | languages/spanish.json | language file | /assets/0/size         | /assets/0       | size          |
      | languages/spanish.json | language file | /assets/1/key          | /assets/1       | key           |
      | packs/manifest.json    | pack manifest | /files/0/sha256        | /files/0        | sha256        |
      | packs/manifest.json    | pack manifest | /patchVersion          | /               | patchVersion  |

  Scenario Outline: An unknown field is refused by the writer schema
    Given the example "<example>"
    When the field "<field>" is set to <value>
    Then validating it as a <kind> should fail at "<at>" naming "<name>"

    Examples:
      | example                | kind          | field                 | value     | at              | name    |
      | index.json             | index         | /channel              | "dev"     | /               | channel |
      | index.json             | index         | /languages/0/tagId    | 7         | /languages/0    | tagId   |
      | languages/spanish.json | language file | /apps/0/status        | "live"    | /apps/0         | status  |
      | languages/spanish.json | language file | /apps/0/packs/0/url   | "x"       | /apps/0/packs/0 | url     |
      | languages/spanish.json | language file | /apps/0/icon/url      | "x"       | /apps/0/icon    | url     |
      | languages/spanish.json | language file | /assets/0/url         | "x"       | /assets/0       | url     |
      | packs/manifest.json    | pack manifest | /files/0/mtime        | 1         | /files/0        | mtime   |

  Scenario Outline: A value outside its rule is refused
    Given the example "<example>"
    When the field "<field>" is set to <value>
    Then validating it as a <kind> should fail at "<field>"

    Examples:
      | example                | kind          | field                   | value                                                   |
      | index.json             | index         | /schemaVersion          | 3                                                       |
      | languages/spanish.json | language file | /assets/0/type          | "picture"                                               |
      | languages/spanish.json | language file | /assets/0/size          | -1                                                      |
      | languages/spanish.json | language file | /assets/0/size          | 1.5                                                     |
      | languages/spanish.json | language file | /assets/0/key           | ""                                                      |
      | languages/spanish.json | language file | /assets                 | {}                                                      |
      | index.json             | index         | /revision               | 0                                                       |
      | index.json             | index         | /revision               | 1.5                                                     |
      | index.json             | index         | /publishedAt            | "2026-11-13T12:00:00+02:00"                             |
      | index.json             | index         | /publishedAt            | "2026-11-13"                                            |
      | index.json             | index         | /languages/0/direction  | "ttb"                                                   |
      | index.json             | index         | /languages/0/appCount   | 0                                                       |
      | index.json             | index         | /languages/0/code       | "es:mx"                                                 |
      | index.json             | index         | /languages/0/name       | ""                                                      |
      | languages/spanish.json | language file | /schemaVersion          | 1                                                       |
      | languages/spanish.json | language file | /apps/0/orientation     | "sideways"                                              |
      | languages/spanish.json | language file | /apps/0/userType        | "teacher"                                               |
      | languages/spanish.json | language file | /apps/0/cacheable       | "yes"                                                   |
      | languages/spanish.json | language file | /apps/0/packs/0/kind    | "runtime"                                               |
      | languages/spanish.json | language file | /apps/0/packs/0/size    | -1                                                      |
      | languages/spanish.json | language file | /apps/0/icon/path       | "https://storage.googleapis.com/bucket/static/icons/a.png" |
      | languages/spanish.json | language file | /apps/0/icon/size       | 0                                                       |
      | languages/spanish.json | language file | /apps/0/icon/sha256     | "ABC"                                                   |
      | languages/spanish.json | language file | /apps/0/url             | "static/v2/ftm/index.html"                              |
      | languages/spanish.json | language file | /apps/0/url             | "https://apps.curiouslearning.org/ftm/?cr_lang={lang}"  |
      | languages/spanish.json | language file | /apps/0/engine          | "ft:m"                                                  |
      | languages/spanish.json | language file | /apps/1/book            | "my:family"                                             |
      | languages/spanish.json | language file | /apps/0/id              | "ftm:::spanish"                                         |
      | languages/spanish.json | language file | /langCode               | "Spanish"                                               |
      | packs/manifest.json    | pack manifest | /files/0/md5            | "xyz"                                                   |
      | packs/manifest.json    | pack manifest | /version                | 0                                                       |
      | index.json             | index         | /publishedAt            | "2026-13-45T99:99:99Z"                                  |
      | index.json             | index         | /publishedAt            | "2026-11-13T24:00:00Z"                                  |
      | index.json             | index         | /publishedAt            | "2026-11-13T12:60:00Z"                                  |
      | index.json             | index         | /publishedAt            | "2026-11-00T12:00:00Z"                                  |
      | index.json             | index         | /publishedAt            | "2026-02-30T12:00:00Z"                                  |
      | index.json             | index         | /publishedAt            | "2026-04-31T12:00:00Z"                                  |
      | languages/spanish.json | language file | /revision               | 0                                                       |
      | packs/manifest.json    | pack manifest | /files/0/path           | "../../evil.js"                                         |
      | packs/manifest.json    | pack manifest | /files/0/path           | "lang/../../x.js"                                       |
      | packs/manifest.json    | pack manifest | /files/0/path           | "/index.html"                                           |
      | packs/manifest.json    | pack manifest | /files/0/path           | "./index.html"                                          |
      | packs/manifest.json    | pack manifest | /files/0/path           | "lang//x.json"                                          |
      | packs/manifest.json    | pack manifest | /files/0/path           | "lang/"                                                 |
      | packs/manifest.json    | pack manifest | /files/0/path           | "lang\u005cx.json"                                      |
      | packs/manifest.json    | pack manifest | /files/0/path           | "lang/\u0000x.json"                                     |
      | packs/manifest.json    | pack manifest | /files/0/path           | "lang/x\u001f.json"                                     |
      | packs/manifest.json    | pack manifest | /files/0/path           | "x.js?v=1"                                              |
      | packs/manifest.json    | pack manifest | /files/0/path           | "x.js#top"                                              |
      | packs/manifest.json    | pack manifest | /files/0/path           | "..."                                                   |
      | packs/manifest.json    | pack manifest | /indexRel               | "../x.html"                                             |
      | packs/manifest.json    | pack manifest | /indexRel               | "."                                                     |
      | packs/manifest.json    | pack manifest | /indexRel               | "/index.html"                                           |
      | packs/manifest.json    | pack manifest | /itemId                 | "../x"                                                  |
      | packs/manifest.json    | pack manifest | /itemId                 | "a/b"                                                   |
      | packs/manifest.json    | pack manifest | /itemId                 | "-x"                                                    |

  Scenario Outline: Packs follow the app's tiers
    Given the example "languages/spanish.json"
    When the packs of app <app> are "<kinds>"
    Then validating it as a language file should fail at "/apps/<app>/packs"

    Examples:
      | app | kinds              |
      | 0   | engine,core,lang   |
      | 0   | engine             |
      | 0   | lang,lang,engine   |
      | 1   | engine,lang        |
      | 1   | engine,core,core,lang |

  Scenario: The schemas state the reader, versioning, id and icon rules
    Then the "index" schema description should say "readers MUST ignore fields they do not know"
    And the "language file" schema description should say "readers MUST ignore fields they do not know"
    And the "pack manifest" schema description should say "readers MUST ignore fields they do not know"
    And the "index" schema description should say "adding an optional field keeps schemaVersion 2; removing, renaming or changing the meaning of a field means schemaVersion 3"
    And the "language file" schema description should say "adding an optional field keeps schemaVersion 2; removing, renaming or changing the meaning of a field means schemaVersion 3"
    And the "language file" schema description should say "no file contains a bucket URL"
    And the "language file" schema at "$defs/app/properties/id" should say "Readers treat it as an opaque label and never parse it"
    And the "language file" schema at "$defs/app/properties/id" should say "app key = <engine> or <engine>:<book>"
    And the "language file" schema at "$defs/app/properties/id" should say "Engine and book slugs never contain ':'"
    And the "language file" schema at "$defs/icon" should say "the engine's default icon, then a general Curious Learning icon"
    And every object in every schema should refuse unknown fields

  Scenario Outline: A safe value stays valid
    Given the example "<example>"
    When the field "<field>" is set to <value>
    Then it should still be a valid <kind>

    Examples:
      | example                | kind          | field         | value                      |
      | index.json             | index         | /languages    | []                         |
      | index.json             | index         | /publishedAt  | "2028-02-29T23:59:59.123Z" |
      | languages/spanish.json | language file | /apps         | []                         |
      | languages/spanish.json | language file | /assets       | []                         |
      | languages/spanish.json | language file | /assets/0/size | null                      |
      | languages/spanish.json | language file | /assets/0/size | 0                         |
      | packs/manifest.json    | pack manifest | /files/0/path | ".well-known/a.json"       |
      | packs/manifest.json    | pack manifest | /files/0/path | "img/cat 1 (big).png"      |
      | packs/manifest.json    | pack manifest | /indexRel     | "game/index.html"          |
      | packs/manifest.json    | pack manifest | /indexRel     | "index.html"               |
      | packs/manifest.json    | pack manifest | /indexRel     | ""                         |

  Scenario Outline: A missing book is the only problem reported
    Given the example "languages/spanish.json"
    When the field "/apps/<app>/book" is removed
    Then validating it as a language file should fail only at "/apps/<app>" naming "book"

    Examples:
      | app |
      | 0   |
      | 1   |
