Feature: Language app overrides repository contract (spec 029)
  Every LanguageAppOverridesRepository implementation (the mock and Postgres) behaves the same. Each scenario starts
  from the rows it lists (the mock is built from them; Postgres gets them inserted into a fresh database).

  Background:
    Given an overrides repository holding:
      | langCode | appKey       | state   | title           | sortOrder |
      | en       | ftm          | on      | Feed (English)  | 1         |
      | en       | crwp:the-cat | off     |                 |           |
      | es       | ftm          | removed |                 | 3         |
      | fr       | crwp:a-book  |         |                 |           |

  Scenario: Rows are found for one language, several, or all, by language then app key
    Then the overrides of "en" should be "en/crwp:the-cat, en/ftm"
    And the overrides of "en, es" should be "en/crwp:the-cat, en/ftm, es/ftm"
    And all overrides should be "en/crwp:the-cat, en/ftm, es/ftm, fr/crwp:a-book"
    And the overrides of "" should be ""
    And the overrides of "zz" should be ""

  Scenario: Every column reads back as stored
    Then the override "en/ftm" should have state "on", title "Feed (English)", order 1, updated by "editor@example.org"
    And the override "en/crwp:the-cat" should have state "off", no title and no order

  Scenario: A row stored without a state reads back as on
    Then the override "fr/crwp:a-book" should have state "on", no title and no order

  Scenario: Deleting a language's rows leaves the others
    When I delete the overrides of "en"
    Then 2 overrides should have been deleted
    And all overrides should be "es/ftm, fr/crwp:a-book"
    When I delete the overrides of "en"
    Then 0 overrides should have been deleted

  Scenario: Returned rows are copies
    When I change the title of a returned "en/ftm" row
    Then the override "en/ftm" should have state "on", title "Feed (English)", order 1, updated by "editor@example.org"
