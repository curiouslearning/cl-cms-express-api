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

  Scenario: An oversized package is refused
    Given a package whose files inflate to 2048 bytes
    When it is extracted with a limit of 1024 bytes
    Then the extraction should be refused as too large

  Scenario: Entries escaping the package are ignored
    Given a package with the files "index.html", "../evil.js" and "/abs.js"
    When it is extracted
    Then the extracted files should be "index.html"

  Scenario Outline: The console bridge is injected first, whatever the page looks like
    Then injecting the console bridge into "<html>" should put it <where>

    Examples:
      | html                                                         | where                        |
      | <html><head><title>x</title></head><body></body></html>      | right after the head tag     |
      | <HTML><HEAD lang="en"><script src="a.js"></script></HEAD></HTML> | right after the head tag |
      | <script src="game.js"></script><p>no head</p>                | at the very start            |

  Scenario Outline: Pages without a head keep their doctype first
    Then injecting the console bridge into "<html>" should put it <where>

    Examples:
      | html                                                          | where                          |
      | <!DOCTYPE html><html lang="en"><body><script src="g.js"></script></body></html> | inside a new head after the html tag |
      | <!doctype html><p>no html or head</p>                         | right after the doctype        |
      | <!-- <head> is mentioned here --><html><head></head></html>   | after the real head tag        |

  Scenario: The bridge script really posts the CMS message shape
    When the console bridge runs in a page that logs "hello" and warns about an object
    Then the parent should receive "cr-preview-log" messages with levels "info, log, warn"
    And every message should have a string msg of at most 500 characters
