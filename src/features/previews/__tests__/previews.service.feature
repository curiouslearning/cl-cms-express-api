Feature: Previews service
  Preview tokens and the query string games are started with.

  Scenario: Tokens expire after 30 minutes
    Given a preview created at "2026-10-02T08:00:00.000Z"
    Then its token should be valid at "2026-10-02T08:29:59.000Z"
    And its token should not be valid at "2026-10-02T08:30:00.000Z"

  Scenario Outline: The entry query comes from the engine's URL template
    Then the entry query for "<template>" with language "<lang>" and book "<book>" should be "<query>"

    Examples:
      | template                                                  | lang | book    | query                    |
      | https://apps.curiouslearning.org/ftm/?cr_lang={lang}      | en   |         | ?cr_lang=en              |
      | https://apps.curiouslearning.org/crwp/?book={book}&lang={lang} | sw   | my-book | ?book=my-book&lang=sw |
      | https://apps.example.org/plain/                           | en   |         |                          |
      | relative/path?l={lang}                                    | fr   |         | ?l=fr                    |
