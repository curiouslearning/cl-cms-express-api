Feature: Generating the v2 files from a snapshot (spec 031, CLT-207)
  generateV2Files turns a snapshot (languages, each with its spec 029 app list, a revision and a publish time) into the
  v2 files to publish: bucket path -> JSON text. It is pure: every scenario gives its own snapshot.
  App rows are in list order; an app is visible unless its state is off/removed or it is blocked.
  Pack ids: "engine-<engine>", "core-<engine>-<book>", "lang-<engine>[-<book>]-<lang>"; the icon is the lang pack's.

  Scenario: An active language with 2 visible apps is published with both, in list order (US1.1, AC2)
    Given the languages:
      | code | status |
      | en   | active |
    And the apps:
      | lang | engine | book    |
      | en   | crwp   | the-cat |
      | en   | ftm    |         |
    When the v2 files are generated
    Then the files should be "static/v2/languages/en.json, static/v2/index.json"
    And the index should list "en:2"
    And the file of "en" should have the apps "crwp:the-cat::en, ftm::en"

  Scenario: An active language without a visible app is not published (US1.2, AC3)
    Given the languages:
      | code | status |
      | en   | active |
      | fr   | active |
      | sw   | active |
    And the apps:
      | lang | engine | state | blocked |
      | fr   | ftm    | off   |         |
      | sw   | ftm    | on    | yes     |
      | sw   | crwp   | on    | yes     |
    When the v2 files are generated
    Then the files should be "static/v2/index.json"
    And the index should list ""

  Scenario: Draft and retired languages are not published (US1.3, AC4)
    Given the languages:
      | code | status  |
      | en   | draft   |
      | fr   | retired |
      | sw   | active  |
    And the apps:
      | lang | engine |
      | en   | ftm    |
      | fr   | ftm    |
      | sw   | ftm    |
    When the v2 files are generated
    Then the files should be "static/v2/languages/sw.json, static/v2/index.json"
    And the index should list "sw:1"

  Scenario: No publishable language gives an index with no languages (US1.4, AC5)
    Given the languages:
      | code | status |
      | en   | draft  |
    And the apps:
      | lang | engine |
      | en   | ftm    |
    When the v2 files are generated
    Then the files should be "static/v2/index.json"
    And the index should list ""

  Scenario: An empty snapshot gives an index with no languages (US1.4, AC5)
    Given the languages:
      | code | status |
    When the v2 files are generated
    Then the files should be "static/v2/index.json"
    And the index should list ""

  Scenario: Only visible apps are written; blocked and switched-off apps are left out (US1.5, AC11 blocked app)
    Given the languages:
      | code | status |
      | en   | active |
    And the apps:
      | lang | engine | book    | state   | blocked |
      | en   | ftm    |         | on      |         |
      | en   | crwp   | the-cat | on      | yes     |
      | en   | crwp   | the-dog | off     |         |
      | en   | crwp   | the-pig | removed |         |
    When the v2 files are generated
    Then the index should list "en:1"
    And the file of "en" should have the apps "ftm::en"

  Scenario: An RTL language keeps its script and direction (US1.6, AC11 RTL language)
    Given the languages:
      | code   | status | name   | nativeName | englishName | script | direction |
      | arabic | active | Arabic | العربية    | Arabic      | Arabic | rtl       |
    And the apps:
      | lang   | engine |
      | arabic | ftm    |
    When the v2 files are generated
    Then the index entry of "arabic" should be:
      """
      { "code": "arabic", "name": "Arabic", "nativeName": "العربية", "englishName": "Arabic", "script": "Arabic", "direction": "rtl", "appCount": 1 }
      """

  Scenario: Language fields map to the index fields (US1.7)
    Given the languages:
      | code | status | name     | nativeName | englishName | script | direction |
      | es   | active | Español! | Español    | Spanish     | Latin  | ltr       |
    And the apps:
      | lang | engine |
      | es   | ftm    |
    When the v2 files are generated
    Then the index entry of "es" should be:
      """
      { "code": "es", "name": "Español!", "nativeName": "Español", "englishName": "Spanish", "script": "Latin", "direction": "ltr", "appCount": 1 }
      """

  Scenario: A three-tier app has its book and three packs with only kind, id and size (US1.8, AC11 three-tier app)
    Given the languages:
      | code    | status |
      | spanish | active |
    And the apps:
      | lang    | engine | book      | title     |
      | spanish | crwp   | my-family | My Family |
    When the v2 files are generated
    Then the app "crwp:my-family::spanish" of "spanish" should be:
      """
      {
        "id": "crwp:my-family::spanish", "engine": "crwp", "book": "my-family", "title": "My Family",
        "url": "https://apps.curiouslearning.org/crwp/?book=my-family&lang=spanish",
        "orientation": "portrait", "userType": "child", "cacheable": true,
        "icon": { "path": "static/icons/lang-crwp-my-family-spanish.png", "size": 1000, "sha256": "aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa" },
        "packs": [
          { "kind": "engine", "id": "engine-crwp", "size": 300 },
          { "kind": "core", "id": "core-crwp-my-family", "size": 200 },
          { "kind": "lang", "id": "lang-crwp-my-family-spanish", "size": 100 }
        ]
      }
      """

  Scenario: The app list's title is written (US1.9)
    Given the languages:
      | code | status |
      | en   | active |
    And the apps:
      | lang | engine | title                      |
      | en   | ftm    | Feed The Monster (English) |
    When the v2 files are generated
    Then the app "ftm::en" of "en" should have the title "Feed The Monster (English)"

  Scenario: The app list's order is kept, even when it is not alphabetical (US1.10)
    Given the languages:
      | code | status |
      | en   | active |
    And the apps:
      | lang | engine | book  | title |
      | en   | crwp   | zebra | Zebra |
      | en   | crwp   | apple | Apple |
    When the v2 files are generated
    Then the file of "en" should have the apps "crwp:zebra::en, crwp:apple::en"

  Scenario: The game URL is the engine template filled with the language and the book (US1.11, AC9)
    Given the languages:
      | code    | status |
      | spanish | active |
    And the apps:
      | lang    | engine | book      |
      | spanish | crwp   | my-family |
    When the v2 files are generated
    Then the app "crwp:my-family::spanish" of "spanish" should have the URL "https://apps.curiouslearning.org/crwp/?book=my-family&lang=spanish"
    And no app URL should contain a placeholder

  Scenario: Icons and packs use the path rules and no file contains a bucket URL (US1.12, AC10)
    Given the languages:
      | code | status |
      | en   | active |
      | es   | active |
    And the apps:
      | lang | engine | book    |
      | en   | ftm    |         |
      | en   | crwp   | the-cat |
      | es   | ftm    |         |
    When the v2 files are generated
    Then every icon path should be a content-store icon path
    And every pack should have exactly the keys "kind, id, size"
    And no file should contain "storage.googleapis.com" or "gs://"

  Scenario: Every file carries the revision; the index carries the publish time (US1.13, AC8)
    Given the languages:
      | code | status |
      | en   | active |
      | es   | active |
    And the apps:
      | lang | engine |
      | en   | ftm    |
      | es   | ftm    |
    And the revision is 7 published at "2026-11-20T09:30:00.000Z"
    When the v2 files are generated
    Then the index should have the revision 7 and the publish time "2026-11-20T09:30:00.000Z"
    And every language file should have the revision 7
    And every file should have the schema version 2

  Scenario: The index lists languages by English name, then code (US1.14)
    Given the languages:
      | code | status | englishName |
      | sw   | active | Swahili     |
      | ar   | active | Arabic      |
      | en   | active | English     |
      | b    | active | Twin        |
      | a    | active | Twin        |
    And the apps:
      | lang | engine |
      | sw   | ftm    |
      | ar   | ftm    |
      | en   | ftm    |
      | b    | ftm    |
      | a    | ftm    |
    When the v2 files are generated
    Then the index should list "ar:1, en:1, sw:1, a:1, b:1"
    And the files should be "static/v2/languages/ar.json, static/v2/languages/en.json, static/v2/languages/sw.json, static/v2/languages/a.json, static/v2/languages/b.json, static/v2/index.json"

  Scenario: The index is alphabetical, whatever the case and accents of the English names (spec 033 US1.1, US1.2, CLT-264 AC1)
    Given the languages:
      | code | status | englishName |
      | zu   | active | Zulu        |
      | xh   | active | isiZulu     |
      | om   | active | Oromo       |
      | af   | active | afrikaans   |
      | frr  | active | Öömrang     |
      | en   | active | English     |
      | ee   | active | Éwé         |
    And the apps:
      | lang | engine |
      | zu   | ftm    |
      | xh   | ftm    |
      | om   | ftm    |
      | af   | ftm    |
      | frr  | ftm    |
      | en   | ftm    |
      | ee   | ftm    |
    When the v2 files are generated
    Then the index should list "af:1, en:1, ee:1, xh:1, frr:1, om:1, zu:1"
    And the files should be "static/v2/languages/af.json, static/v2/languages/en.json, static/v2/languages/ee.json, static/v2/languages/xh.json, static/v2/languages/frr.json, static/v2/languages/om.json, static/v2/languages/zu.json, static/v2/index.json"

  Scenario: English names that differ only by case are listed by code (spec 033 US1.4, CLT-264 AC1)
    Given the languages:
      | code | status | englishName |
      | zu-b | active | Zulu        |
      | zu-a | active | zulu        |
      | ee-b | active | Ewe         |
      | ee-a | active | Éwé         |
    And the apps:
      | lang | engine |
      | zu-b | ftm    |
      | zu-a | ftm    |
      | ee-b | ftm    |
      | ee-a | ftm    |
    When the v2 files are generated
    Then the index should list "ee-a:1, ee-b:1, zu-a:1, zu-b:1"

  Scenario: The generator has no order rule of its own (spec 033 US3.2, CLT-264 AC3)
    Then the source "src/features/v2-publish/v2-publish.generate.ts" should mention "compareIndexLanguages("
    And no v2-publish source should mention "localeCompare, Collator, a < b, a > b"

  Scenario: Title and order overrides from the real spec 029 builder reach the file (US1.15, AC11 title and order override)
    Given the languages:
      | code | status |
      | en   | active |
    And the app list of "en" is built by the spec 029 builder with a title override "The Cat (English)" on "crwp:the-cat" and the saved order "crwp:the-cat" first
    When the v2 files are generated
    Then the file of "en" should have the apps "crwp:the-cat::en, ftm::en"
    And the app "crwp:the-cat::en" of "en" should have the title "The Cat (English)"
    And the app "crwp:the-cat::en" of "en" should have the URL "https://apps.curiouslearning.org/crwp/?book=the-cat&lang=en"
    And the text of "static/v2/languages/en.json" should contain "https://apps.curiouslearning.org/crwp/?book=the-cat&lang=en"
    And every file should pass the v2 validator

  Scenario Outline: The publish rule on its own (US1.16)
    Given a language entry with the status "<status>" and <visible> visible apps
    Then it should be publishable: <publishable>

    Examples:
      | status  | visible | publishable |
      | active  | 1       | yes         |
      | active  | 0       | no          |
      | draft   | 1       | no          |
      | retired | 1       | no          |

  Scenario Outline: A language manifest in Development is never published; one in QA or Production is (#122)
    Given a language entry with the status "active" and 1 visible apps
    And its language manifest is in "<state>"
    Then it should be publishable: <publishable>

    Examples:
      | state       | publishable |
      | development | no          |
      | qa          | yes         |
      | production  | yes         |

  Scenario: A language whose manifest is in Development leaves no file; the others are written (#122)
    Given the languages:
      | code | status |
      | en   | active |
      | sw   | active |
    And the apps:
      | lang | engine |
      | en   | ftm    |
      | sw   | ftm    |
    And the language manifest of "sw" is in "development"
    When the v2 files are generated
    Then the files should be "static/v2/languages/en.json, static/v2/index.json"
    And the index should list "en:1"

  Scenario Outline: An empty language name is refused, naming the index and the field (US2.1, AC6, edge cases)
    Given the languages:
      | code | status | name   | nativeName   | englishName   |
      | en   | active | <name> | <nativeName> | <englishName> |
    And the apps:
      | lang | engine |
      | en   | ftm    |
    When the v2 files are generated
    Then it should fail for the file "static/v2/index.json" at "<path>"

    Examples:
      | name    | nativeName | englishName | path                    |
      | English |            | English     | /languages/0/nativeName |
      |         | English    | English     | /languages/0/name       |
      | English | English    |             | /languages/0/englishName |

  Scenario: An app that breaks the language file schema is refused, naming the file and the field (US2.4, AC6)
    Given the languages:
      | code | status |
      | en   | active |
    And the apps:
      | lang | engine | title |
      | en   | ftm    |       |
    And the app "ftm::en" has an empty title
    When the v2 files are generated
    Then it should fail for the file "static/v2/languages/en.json" at "/apps/0/title"

  Scenario Outline: A visible app missing data a v2 app needs is refused (US2.5)
    Given the languages:
      | code | status |
      | en   | active |
    And the apps:
      | lang | engine |
      | en   | ftm    |
    And the app "ftm::en" has no <missing>
    When the v2 files are generated
    Then it should fail for the file "static/v2/languages/en.json" at "<path>" naming "ftm::en"

    Examples:
      | missing         | path                 |
      | engine settings | /apps/0/engine       |
      | URL             | /apps/0/url          |
      | user type       | /apps/0/userType     |
      | icon            | /apps/0/icon         |
      | pack size       | /apps/0/packs/1/size |

  Scenario Outline: The import check finds every way of loading a module (C-003)
    Then the import check should find "<source>" in the line "<line>"

    Examples:
      | line                                   | source       |
      | import { a } from 'node:fs';           | node:fs      |
      | import { a } from "node:fs";           | node:fs      |
      | export { a } from './x';               | ./x          |
      | import 'node:fs';                      | node:fs      |
      | import "node:fs";                      | node:fs      |
      | const m = await import('node:fs');     | node:fs      |
      | const m = await import(name);          | <dynamic>    |
      | const m = require('node:fs');          | node:fs      |
      | const m = require(name);               | <dynamic>    |

  Scenario: The generator uses no database, repository, network, clock or environment (C-003, AC1)
    Then the v2-publish sources should import only "@/features/v2-format, @/features/language-apps, @/features/languages"
    And no v2-publish source should mention "Date, fetch, process.env, @/shared/db, Repository"

  Scenario: A language's asset set is written as given, after the apps (CLT-130)
    Given the languages:
      | code | status |
      | en   | active |
    And the apps:
      | lang | engine |
      | en   | ftm    |
    And the language "en" has the assets "en.grapheme.a:grapheme:1300, en.grapheme.b:grapheme:0, en.word.cat:word:unknown"
    When the v2 files are generated
    Then the file of "en" should have the assets "en.grapheme.a:grapheme:1300, en.grapheme.b:grapheme:0, en.word.cat:word:unknown"
    And the keys of the file of "en" should be "schemaVersion, revision, langCode, apps, assets"

  Scenario: Without an asset set, the file has no assets field (CLT-130)
    Given the languages:
      | code | status |
      | en   | active |
    And the apps:
      | lang | engine |
      | en   | ftm    |
    When the v2 files are generated
    Then the keys of the file of "en" should be "schemaVersion, revision, langCode, apps"

  Scenario: An asset set out of order is written in key order (CLT-130 review #9)
    Given the languages:
      | code | status |
      | en   | active |
    And the apps:
      | lang | engine |
      | en   | ftm    |
    And the language "en" has the assets "en.grapheme.b:grapheme:0, en.word.cat:word:5, en.grapheme.a:grapheme:7"
    When the v2 files are generated
    Then the file of "en" should have the assets "en.grapheme.a:grapheme:7, en.grapheme.b:grapheme:0, en.word.cat:word:5"

  Scenario: An asset set that lists a key twice is refused, naming the file (CLT-130)
    Given the languages:
      | code | status |
      | en   | active |
    And the apps:
      | lang | engine |
      | en   | ftm    |
    And the language "en" has the assets "en.grapheme.a:grapheme:0, en.grapheme.a:grapheme:0"
    When the v2 files are generated
    Then it should fail for the file "static/v2/languages/en.json" at "/assets/1/key"
