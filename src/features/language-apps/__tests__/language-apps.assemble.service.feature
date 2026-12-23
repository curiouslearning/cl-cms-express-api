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
      | kind   | engine | book | lang | version | ready | icon  |
      | engine | ftm    |      |      | 1       | 100   |       |
      | lang   | ftm    |      | en   | 1       | 10    | 1:abc |
      | lang   | ftm    |      | fr   | 1       | 10    | 1:abc |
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

  Scenario: A ready app with an icon, valid settings and no override is visible (AC4, AC5)
    Given the packs:
      | kind   | engine | book | lang | version | ready | icon       |
      | engine | ftm    |      |      | 1       | 100   |            |
      | lang   | ftm    |      | en   | 1       | 10    | 1234:abc1  |
    When the list of "en" is built
    Then the app "ftm" should have no problems and be visible
    And the app "ftm" should match:
      """
      { "icon": { "path": "static/icons/lang-ftm-en-v1.png", "size": 1234, "sha256": "abc1" } }
      """
    And the visible count should be 1

  Scenario: No engine pack, or no engine record, is a missing runtime (AC5)
    Given the packs:
      | kind | engine | book | lang | version | ready | icon   |
      | lang | ftm    |      | en   | 1       | 10    | 1:abc  |
    When the list of "en" is built
    Then the app "ftm" should have the problems:
      """
      [ { "code": "missing-runtime", "missing": "engine-pack" } ]
      """
    And the app "ftm" should not be visible
    Given there is no engine record for "ftm"
    When the list of "en" is built
    Then the app "ftm" should have the problems:
      """
      [ { "code": "missing-runtime", "missing": "engine-record" } ]
      """
    And the app "ftm" should match:
      """
      { "engine": null, "title": "ftm" }
      """

  Scenario: A user type the v2 file does not allow blocks the app
    Given the engine "ftm" has the user type "teacher"
    And the packs:
      | kind   | engine | book | lang | version | ready | icon  |
      | engine | ftm    |      |      | 1       | 100   |       |
      | lang   | ftm    |      | en   | 1       | 10    | 1:abc |
    When the list of "en" is built
    Then the app "ftm" should have the problems:
      """
      [ { "code": "invalid-engine-settings", "field": "userType", "reason": "must be child, parent or both" } ]
      """
    And the app "ftm" should match:
      """
      { "engine": { "userType": null } }
      """
    And the app "ftm" should not be visible

  Scenario Outline: A URL that cannot be filled or is not absolute blocks the app
    Given the engine "ftm" has the URL template "<template>"
    And the packs:
      | kind   | engine | book | lang | version | ready | icon  |
      | engine | ftm    |      |      | 1       | 100   |       |
      | lang   | ftm    |      | en   | 1       | 10    | 1:abc |
    When the list of "en" is built
    Then the app "ftm" should have the problems:
      """
      [ { "code": "invalid-engine-settings", "field": "url", "reason": "<reason>" } ]
      """
    And the app "ftm" should match:
      """
      { "engine": { "url": null } }
      """

    Examples:
      | template                                     | reason                                      |
      | https://apps.example.org/?b={book}&l={lang}  | {book} is not filled: the app has no book   |
      | https://apps.example.org/?l={lang}&x={x}     | the URL template has an unknown placeholder |
      | /ftm/?l={lang}                               | not an absolute http(s) URL                 |
      | ftp://apps.example.org/?l={lang}             | not an absolute http(s) URL                 |
      | HTTPS://apps.example.org/?l={lang}           | not an absolute http(s) URL                 |
      | https://apps.example.org/?n=Feed Monster&l={lang} | not an absolute http(s) URL            |
      | http:/apps.example.org/?l={lang}             | not an absolute http(s) URL                 |
      | https:apps.example.org/?l={lang}             | not an absolute http(s) URL                 |

  Scenario: A book app without a core pack for its book is missing its book pack (AC5)
    Given the packs:
      | kind   | engine | book      | lang | version | ready | icon  |
      | engine | crwp   |           |      | 1       | 100   |       |
      | lang   | crwp   | my-family | en   | 1       | 10    | 1:abc |
    When the list of "en" is built
    Then the app "crwp:my-family" should have the problems:
      """
      [ { "code": "missing-book-pack", "bookSlug": "my-family" } ]
      """

  Scenario: A language pack without a content-store icon is missing its icon, even with an old private icon (AC5, Q4)
    Given the packs:
      | kind   | engine | book | lang | version | ready | icon | privateIcon |
      | engine | ftm    |      |      | 1       | 100   |      |             |
      | lang   | ftm    |      | en   | 1       | 10    |      | yes         |
    When the list of "en" is built
    Then the app "ftm" should have the problems:
      """
      [ { "code": "missing-icon", "pack": { "id": "lang-ftm-en-v1", "kind": "lang", "version": 1 } } ]
      """
    And the app "ftm" should match:
      """
      { "icon": null }
      """

  Scenario: Every chosen pack without public files is not ready, the newest one even when an older one is (AC5, Q5)
    Given the packs:
      | kind   | engine | book    | lang | version | ready | icon  |
      | engine | crwp   |         |      | 1       |       |       |
      | core   | crwp   | the-cat |      | 1       | 20    |       |
      | lang   | crwp   | the-cat | en   | 1       | 10    | 1:abc |
      | lang   | crwp   | the-cat | en   | 2       |       | 1:abc |
    When the list of "en" is built
    Then the app "crwp:the-cat" should have the problems:
      """
      [ { "code": "pack-not-ready", "pack": { "id": "engine-crwp-v1", "kind": "engine", "version": 1 } },
        { "code": "pack-not-ready", "pack": { "id": "lang-crwp-the-cat-en-v2", "kind": "lang", "version": 2 } } ]
      """

  Scenario: Several problems are listed in a fixed order
    Given the engine "crwp" has the user type "teacher"
    And the packs:
      | kind | engine | book      | lang | version |
      | lang | crwp   | my-family | en   | 1       |
    When the list of "en" is built
    Then the app "crwp:my-family" should have the problems:
      """
      [ { "code": "missing-runtime", "missing": "engine-pack" },
        { "code": "invalid-engine-settings", "field": "userType", "reason": "must be child, parent or both" },
        { "code": "missing-book-pack", "bookSlug": "my-family" },
        { "code": "missing-icon", "pack": { "id": "lang-crwp-my-family-en-v1", "kind": "lang", "version": 1 } },
        { "code": "pack-not-ready", "pack": { "id": "lang-crwp-my-family-en-v1", "kind": "lang", "version": 1 } } ]
      """

  Scenario: The result counts the visible apps (AC7)
    Given the packs:
      | kind   | engine | book      | lang | version | ready | icon  |
      | engine | ftm    |           |      | 1       | 100   |       |
      | lang   | ftm    |           | en   | 1       | 10    | 1:abc |
      | engine | crwp   |           |      | 1       | 100   |       |
      | core   | crwp   | the-cat   |      | 1       | 20    |       |
      | lang   | crwp   | the-cat   | en   | 1       | 10    | 1:abc |
      | lang   | crwp   | my-family | en   | 1       | 10    | 1:abc |
    When the list of "en" is built
    Then the apps should be "ftm, crwp:my-family, crwp:the-cat"
    And the visible count should be 2

  Scenario: Off and removed apps are listed, not visible, and keep their problems (AC6)
    Given the packs:
      | kind   | engine | book      | lang | version | ready | icon  |
      | engine | ftm    |           |      | 1       | 100   |       |
      | lang   | ftm    |           | en   | 1       | 10    | 1:abc |
      | lang   | crwp   | my-family | en   | 1       | 10    | 1:abc |
      | lang   | crwp   | the-cat   | en   | 1       | 10    |       |
    And the overrides:
      | lang | appKey         | state   | title | order |
      | en   | ftm            | off     |       |       |
      | en   | crwp:my-family | removed |       |       |
      | en   | crwp:the-cat   | off     |       |       |
    When the list of "en" is built
    Then the app "ftm" should match:
      """
      { "state": "off", "problems": [], "visible": false }
      """
    And the app "crwp:my-family" should match:
      """
      { "state": "removed", "visible": false }
      """
    And the app "crwp:my-family" should not be visible
    And the app "crwp:my-family" should have problems
    And the app "crwp:the-cat" should match:
      """
      { "state": "off", "visible": false }
      """
    And the app "crwp:the-cat" should have problems
    And the visible count should be 0

  Scenario: A saved title replaces the default; an empty or blank one does not (AC4)
    Given the packs:
      | kind | engine | book      | lang | version |
      | lang | ftm    |           | en   | 1       |
      | lang | crwp   | the-cat   | en   | 1       |
      | lang | crwp   | my-family | en   | 1       |
    And the overrides:
      | lang | appKey         | state | title                 | order |
      | en   | ftm            | on    | placeholder           |       |
      | en   | crwp:the-cat   | on    |                       |       |
      | en   | crwp:my-family | on    |                       |       |
    And the override "en" "ftm" has the title "  Feed (English) "
    And the override "en" "crwp:my-family" has the title "   "
    When the list of "en" is built
    Then the app "ftm" should match:
      """
      { "title": "Feed (English)", "defaultTitle": "Feed The Monster", "isDefaultTitle": false }
      """
    And the app "crwp:the-cat" should match:
      """
      { "title": "The Cat", "isDefaultTitle": true }
      """
    And the app "crwp:my-family" should match:
      """
      { "title": "my-family", "isDefaultTitle": true }
      """

  Scenario: A removed app keeps its saved title and order
    Given the packs:
      | kind | engine | book | lang | version |
      | lang | ftm    |      | en   | 1       |
    And the overrides:
      | lang | appKey | state   | title     | order |
      | en   | ftm    | removed | Old title | 4     |
    When the list of "en" is built
    Then the app "ftm" should match:
      """
      { "state": "removed", "title": "Old title", "order": 4 }
      """

  Scenario: An override without a language pack makes no app (AC10)
    Given the packs:
      | kind | engine | book | lang | version |
      | lang | ftm    |      | en   | 1       |
    And the overrides:
      | lang | appKey        | state | title | order |
      | en   | crwp:old-book | off   |       | 1     |
      | fr   | ftm           | off   |       |       |
    When the list of "en" is built
    Then the apps should be "ftm"
    And the app "ftm" should match:
      """
      { "state": "on", "order": null }
      """

  Scenario: An app whose packs are deleted and come back keeps its saved state, title and order
    Given the packs:
      | kind | engine | book | lang | version |
      | lang | ftm    |      | en   | 1       |
    And the overrides:
      | lang | appKey | state | title     | order |
      | en   | ftm    | off   | My title  | 2     |
    And the language packs of "ftm" in "en" are deleted
    When the list of "en" is built
    Then the apps should be ""
    Given the packs:
      | kind | engine | book | lang | version |
      | lang | ftm    |      | en   | 2       |
    When the list of "en" is built
    Then the app "ftm" should match:
      """
      { "state": "off", "title": "My title", "order": 2 }
      """

  Scenario: Saved orders first, then by title, then by app key (AC11)
    Given the books:
      | engine | slug | title  |
      | crwp   | a    | A book |
      | crwp   | b    | B book |
      | crwp   | c    | Zebra  |
      | crwp   | d    | apple  |
    And the packs:
      | kind | engine | book | lang | version |
      | lang | crwp   | a    | en   | 1       |
      | lang | crwp   | b    | en   | 1       |
      | lang | crwp   | c    | en   | 1       |
      | lang | crwp   | d    | en   | 1       |
    And the overrides:
      | lang | appKey | state | title | order |
      | en   | crwp:a | on    |       | 2     |
      | en   | crwp:b | on    |       | 1     |
    When the list of "en" is built
    Then the apps should be "crwp:b, crwp:a, crwp:d, crwp:c"

  Scenario: Equal saved orders fall back to title, then app key
    Given the books:
      | engine | slug | title |
      | crwp   | x    | Same  |
      | crwp   | w    | Same  |
      | crwp   | v    | Alpha |
    And the packs:
      | kind | engine | book | lang | version |
      | lang | crwp   | x    | en   | 1       |
      | lang | crwp   | w    | en   | 1       |
      | lang | crwp   | v    | en   | 1       |
    And the overrides:
      | lang | appKey | state | title | order |
      | en   | crwp:x | on    |       | 5     |
      | en   | crwp:w | on    |       | 5     |
      | en   | crwp:v | on    |       | 5     |
    When the list of "en" is built
    Then the apps should be "crwp:v, crwp:w, crwp:x"

  Scenario: Every visible app of a realistic list passes the v2 language schema (SC-005)
    Given the engines:
      | slug   | title            | userType | urlTemplate                                                    | cacheable |
      | ftm    | Feed The Monster | child    | https://apps.curiouslearning.org/ftm/?cr_lang={lang}           | true      |
      | crwp   | Curious Reader   | both     | https://apps.curiouslearning.org/crwp/?book={book}&lang={lang} | false     |
      | spaced | Spaced           | child    | https://apps.example.org/?n=Feed Monster&l={lang}              | true      |
      | upper  | Upper            | child    | HTTPS://apps.example.org/?l={lang}                             | true      |
      | teach  | Teacher          | teacher  | https://apps.example.org/?l={lang}                             | true      |
    And the books:
      | engine | slug      | title     |
      | crwp   | the-cat   | The Cat   |
      | crwp   | my-family | My Family |
    And the packs:
      | kind   | engine | book      | lang | version | ready | icon      |
      | engine | ftm    |           |      | 2       | 4200  |           |
      | lang   | ftm    |           | en   | 3       | 1800  | 12:aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa |
      | engine | crwp   |           |      | 1       | 2500  |           |
      | core   | crwp   | the-cat   |      | 1       | 3100  |           |
      | core   | crwp   | my-family |      | 2       | 3200  |           |
      | lang   | crwp   | the-cat   | en   | 1       | 950   | 9:aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa  |
      | lang   | crwp   | my-family | en   | 4       | 960   | 9:aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa  |
      | engine | spaced |           |      | 1       | 10    |           |
      | lang   | spaced |           | en   | 1       | 10    | 9:aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa  |
      | engine | upper  |           |      | 1       | 10    |           |
      | lang   | upper  |           | en   | 1       | 10    | 9:aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa  |
      | engine | teach  |           |      | 1       | 10    |           |
      | lang   | teach  |           | en   | 1       | 10    | 9:aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa  |
    And the overrides:
      | lang | appKey         | state | title              | order |
      | en   | ftm            | on    | Feed (English)     | 1     |
      | en   | crwp:my-family | on    |                    | 2     |
    When the list of "en" is built
    Then the visible apps should pass the v2 language schema
    And the visible count should be 3
    And the apps "spaced, upper, teach" should not be visible

  Scenario: A manifest's entries are its apps, in position order, with the pinned versions (#121)
    Given the packs:
      | kind   | engine | book    | lang | version | ready | icon      |
      | engine | ftm    |         |      | 1       | 10    |           |
      | engine | ftm    |         |      | 2       | 20    |           |
      | lang   | ftm    |         | en   | 1       | 30    | 5:abc     |
      | engine | crwp   |         |      | 1       | 40    |           |
      | core   | crwp   | the-cat |      | 1       | 50    |           |
      | lang   | crwp   | the-cat | en   | 1       | 60    | 6:def     |
    When the manifest list of "en" is built from the entries:
      | appKey       | position | engine         | core               | lang                   | title     | enabled |
      | ftm          | 2        | engine-ftm-v1  |                    | lang-ftm-en-v1         |           | true    |
      | crwp:the-cat | 1        | engine-crwp-v1 | core-crwp-the-cat-v1 | lang-crwp-the-cat-en-v1 | The Paka | true    |
    Then the apps should be "crwp:the-cat, ftm"
    And the app "ftm" should have the packs "engine-ftm-v1 engine v1 10, lang-ftm-en-v1 lang v1 30"
    And the app "ftm" should have no problems and be visible
    And the app "crwp:the-cat" should match:
      """
      { "state": "on", "order": 1, "title": "The Paka", "defaultTitle": "The Cat", "isDefaultTitle": false, "appId": "crwp:the-cat::en" }
      """
    And the visible count should be 2

  Scenario: An entry that is off is listed and not visible (#121)
    Given the packs:
      | kind   | engine | lang | version | ready | icon  |
      | engine | ftm    |      | 1       | 10    |       |
      | lang   | ftm    | en   | 1       | 30    | 5:abc |
    When the manifest list of "en" is built from the entries:
      | appKey | position | engine        | core | lang           | title | enabled |
      | ftm    | 1        | engine-ftm-v1 |      | lang-ftm-en-v1 |       | false   |
    Then the app "ftm" should match:
      """
      { "state": "off", "order": 1, "title": "Feed The Monster", "isDefaultTitle": true, "problems": [], "visible": false }
      """
    And the visible count should be 0

  Scenario: A pinned version that no longer exists is a problem; a missing part is the same problem as today (#121)
    Given the packs:
      | kind   | engine | book    | lang | version | ready | icon  |
      | lang   | ftm    |         | en   | 1       | 30    | 5:abc |
      | engine | crwp   |         |      | 1       | 40    |       |
      | lang   | crwp   | the-cat | en   | 1       | 60    | 6:def |
    When the manifest list of "en" is built from the entries:
      | appKey       | position | engine         | core      | lang                    | title | enabled |
      | ftm          | 1        | engine-ftm-v9  |           | lang-ftm-en-v1          |       | true    |
      | crwp:the-cat | 2        | engine-crwp-v1 |           | lang-crwp-the-cat-en-v1 |       | true    |
      | crwp:the-dog | 3        | engine-crwp-v1 | core-gone | lang-gone               |       | true    |
    Then the app "ftm" should have the problems:
      """
      [{ "code": "pinned-version-missing", "kind": "engine", "itemId": "engine-ftm-v9" }]
      """
    And the app "crwp:the-cat" should have the problems:
      """
      [{ "code": "missing-book-pack", "bookSlug": "the-cat" }]
      """
    And the app "crwp:the-dog" should have the problems:
      """
      [
        { "code": "pinned-version-missing", "kind": "core", "itemId": "core-gone" },
        { "code": "pinned-version-missing", "kind": "lang", "itemId": "lang-gone" }
      ]
      """
    And the app "crwp:the-dog" should have the packs "engine-crwp-v1 engine v1 40"
    And the visible count should be 0

  Scenario: An entry with no engine pin and a pinned pack that is not ready keeps today's problems (#121)
    Given the packs:
      | kind | engine | lang | version | icon  |
      | lang | ftm    | en   | 1       | 5:abc |
    When the manifest list of "en" is built from the entries:
      | appKey | position | engine | core | lang           | title | enabled |
      | ftm    | 1        |        |      | lang-ftm-en-v1 |       | true    |
    Then the app "ftm" should have the problems:
      """
      [
        { "code": "missing-runtime", "missing": "engine-pack" },
        { "code": "pack-not-ready", "pack": { "id": "lang-ftm-en-v1", "kind": "lang", "version": 1 } }
      ]
      """

  Scenario: The games not in the manifest show their default title and no order, whatever an old override row says (#124)
    Given the packs:
      | kind   | engine | book    | lang | version | ready | icon  |
      | engine | ftm    |         |      | 1       | 10    |       |
      | lang   | ftm    |         | en   | 1       | 30    | 5:abc |
      | engine | crwp   |         |      | 1       | 40    |       |
      | core   | crwp   | the-cat |      | 1       | 50    |       |
      | lang   | crwp   | the-cat | en   | 1       | 60    | 6:def |
    And the overrides:
      | lang | appKey       | state | title     | order |
      | en   | crwp:the-cat | on    | Old title | 1     |
    When the published list of "en" is built from a manifest with the entries:
      | appKey | position | engine        | core | lang           | title | enabled |
      | ftm    | 1        | engine-ftm-v1 |      | lang-ftm-en-v1 |       | true    |
    Then the apps should be "ftm, crwp:the-cat"
    And the app "crwp:the-cat" should match:
      """
      { "state": "removed", "title": "The Cat", "isDefaultTitle": true, "order": null, "visible": false }
      """
