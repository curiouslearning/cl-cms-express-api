Feature: Assembling a language's app list (spec 029, CLT-206)
  assembleLanguageApps turns loaded packs, engines, books and overrides into one language's app list. It is pure:
  every scenario gives its own inputs. Pack ids default to "<kind>-<engine>[-<book>][-<lang>]-v<version>".

  Background:
    Given the engines:
      | slug | title            | userType | urlTemplate                                                    | cacheable |
      | ftm  | Feed The Monster | child    | https://apps.curiouslearning.org/ftm/?cr_lang={lang}           | true      |
      | crwp | Curious Reader   | child    | https://apps.curiouslearning.org/crwp/?book={book}&lang={lang} | true      |
    And the books:
      | engine | slug    | title   |
      | crwp   | the-cat | The Cat |

  Scenario: Every engine and book with a language pack in the language is an app (AC1)
    Given the packs:
      | kind   | engine | book    | lang | version |
      | engine | ftm    |         |      | 1       |
      | lang   | ftm    |         | en   | 1       |
      | engine | crwp   |         |      | 1       |
      | core   | crwp   | the-cat |      | 1       |
      | lang   | crwp   | the-cat | en   | 1       |
    When the list of "en" is built
    Then the apps should be "ftm, crwp:the-cat"
    And the app "ftm" should match:
      """
      { "appId": "ftm::en", "engineSlug": "ftm", "bookSlug": null }
      """
    And the app "crwp:the-cat" should match:
      """
      { "appId": "crwp:the-cat::en", "engineSlug": "crwp", "bookSlug": "the-cat" }
      """

  Scenario: The highest version of every slot is chosen, whatever its status (AC2, AC3)
    Given the packs:
      | kind   | engine | book | lang | version | status      | ready   |
      | engine | ftm    |      |      | 1       | production  | 100     |
      | engine | ftm    |      |      | 3       | development | 300     |
      | engine | ftm    |      |      | 2       | production  | 200     |
      | lang   | ftm    |      | en   | 1       | production  | 10      |
      | lang   | ftm    |      | en   | 2       | development |         |
    When the list of "en" is built
    Then the app "ftm" should have the packs "engine-ftm-v3 engine v3 300, lang-ftm-en-v2 lang v2 none"

  Scenario: A book app has its engine, core and language packs, in that order (AC4)
    Given the packs:
      | kind   | engine | book    | lang | version | ready |
      | lang   | crwp   | the-cat | en   | 1       | 30    |
      | core   | crwp   | the-cat |      | 2       | 20    |
      | engine | crwp   |         |      | 1       | 10    |
    When the list of "en" is built
    Then the app "crwp:the-cat" should have the packs "engine-crwp-v1 engine v1 10, core-crwp-the-cat-v2 core v2 20, lang-crwp-the-cat-en-v1 lang v1 30"

  Scenario: A language with no language pack has an empty list (AC8)
    Given the packs:
      | kind   | engine | book | lang | version |
      | engine | ftm    |      |      | 1       |
      | lang   | ftm    |      | fr   | 1       |
    When the list of "en" is built
    Then the apps should be ""
    And the visible count should be 0

  Scenario: Only the language's own packs count (other languages are ignored)
    Given the packs:
      | kind   | engine | book    | lang | version |
      | lang   | ftm    |         | fr   | 1       |
      | lang   | crwp   | the-cat | en   | 1       |
    When the list of "en" is built
    Then the apps should be "crwp:the-cat"

  Scenario: Two languages with the same packs get the same list, whatever their status (AC9)
    Given the packs:
      | kind   | engine | book | lang | version |
      | engine | ftm    |      |      | 1       |
      | lang   | ftm    |      | en   | 1       |
      | lang   | ftm    |      | fr   | 1       |
    When the lists of "en" and "fr" are built
    Then they should be equal apart from the language code, app ids, URLs and language pack ids

  Scenario: Engine settings are carried, with the game URL filled for the language and book (AC4)
    Given the engine "crwp" is not cacheable
    And the packs:
      | kind | engine | book    | lang | version |
      | lang | crwp   | the-cat | en   | 1       |
      | lang | ftm    |         | en   | 1       |
    When the list of "en" is built
    Then the app "crwp:the-cat" should match:
      """
      { "engine": { "orientation": "portrait", "userType": "child", "cacheable": false,
        "urlTemplate": "https://apps.curiouslearning.org/crwp/?book={book}&lang={lang}",
        "url": "https://apps.curiouslearning.org/crwp/?book=the-cat&lang=en" } }
      """
    And the app "ftm" should match:
      """
      { "engine": { "orientation": "landscape", "cacheable": true, "url": "https://apps.curiouslearning.org/ftm/?cr_lang=en" } }
      """

  Scenario: Default titles are the engine title, the book title, or the book slug when the book has no title (Q1)
    Given the packs:
      | kind | engine | book      | lang | version |
      | lang | ftm    |           | en   | 1       |
      | lang | crwp   | the-cat   | en   | 1       |
      | lang | crwp   | my-family | en   | 1       |
    When the list of "en" is built
    Then the apps should be "ftm, crwp:my-family, crwp:the-cat"
    And the app "ftm" should match:
      """
      { "title": "Feed The Monster", "defaultTitle": "Feed The Monster", "isDefaultTitle": true, "state": "on", "order": null }
      """
    And the app "crwp:the-cat" should match:
      """
      { "title": "The Cat", "defaultTitle": "The Cat", "isDefaultTitle": true }
      """
    And the app "crwp:my-family" should match:
      """
      { "title": "my-family", "isDefaultTitle": true }
      """
