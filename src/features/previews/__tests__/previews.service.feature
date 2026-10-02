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

  Scenario Outline: The bridge goes right after the real start of the page, read the way a browser reads tags
    Then injecting the console bridge into "<html>" should put it right after "<anchor>"

    Examples:
      | html                                                                                    | anchor                                                         |
      | <html><head data-x="a>b"><title>x</title></head></html>                                 | <head data-x="a>b">                                            |
      | <html><head data-x='a>b' lang=en><title>x</title></head></html>                         | <head data-x='a>b' lang=en>                                    |
      | <script>var s = "<head>";</script><p>no real head</p>                                   | {start}                                                        |
      | <html><script>var s = "<head>";</script><head></head></html>                           | <html>                                                         |
      | <style>/* <head> */</style><html lang="en"><body></body></html>                         | <html lang="en"><head>                                         |
      | <title><head></title><p>x</p>                                                           | {start}                                                        |
      | <header>top</header><p>x</p>                                                            | {start}                                                        |
      | {BOM}<p>no doctype</p>                                                                  | {BOM}                                                          |
      | {BOM}<!doctype html><p>x</p>                                                            | {BOM}<!doctype html>                                           |
      | {BOM}<html><head></head></html>                                                         | {BOM}<html><head>                                              |
      | <!DOCTYPE html PUBLIC "-//W3C//DTD XHTML 1.0 Strict//EN" "x>y.dtd"><p>x</p>             | <!DOCTYPE html PUBLIC "-//W3C//DTD XHTML 1.0 Strict//EN" "x>   |
      | <!DOCTYPE html PUBLIC "-//W3C//DTD XHTML 1.0//EN" "x>y.dtd"><html><head data-x="a>b"></head></html> | <head data-x="a>b">                  |
      | <!-- <head data-x="a>b"> --><html><HEAD class="a>b"></HEAD></html>                     | <HEAD class="a>b">                                             |
      | <p>1 < 2</p><html><head></head></html>                                                  | <html><head>                                                   |
      | <?xml version="1.0"?><html><head></head></html>                                         | <?xml version="1.0"?><html><head>                              |
      | <p>x</p><!doctype html><p>y</p>                                                         | {start}                                                        |
      | <!-- never closed <head>                                                                | {start}                                                        |
      | <SCRIPT>never closed <head>                                                             | {start}                                                        |
      | <script>a</SCRIPT><head></head>                                                         | {start}                                                        |
      | <!doctype html><script src="early.js"></script><html><head></head></html>               | <!doctype html>                                                |
      | <html><SCRIPT src="a.js"></SCRIPT><head><script src="b.js"></script></head></html>     | <html>                                                         |
      | <!doctype html><html lang="en"><script>early()</script><body></body></html>             | <html lang="en"><head>                                         |
      | <template><head></head><script>x</script></template><html><head></head></html>          | <template><head></head><script>x</script></template><html><head> |
      | <template><script>x</script></template><p>x</p>                                         | {start}                                                        |
      | <html><template><script>t</script></template><script>real()</script><head></head></html> | <html><template><script>t</script></template>                |
      | <TEMPLATE><html><head></head></html></TEMPLATE><p>x</p>                                 | {start}                                                        |
      | <!DOCTYPE html PUBLIC "x>y"><p>z</p>                                                    | <!DOCTYPE html PUBLIC "x>                                      |
      | <?xml a="b>c"?><html><head></head></html>                                               | <html><head>                                                   |

  Scenario: The bridge script really posts the CMS message shape
    When the console bridge runs in a page that logs "hello" and warns about an object
    Then the parent should receive "cr-preview-log" messages with levels "info, log, warn"
    And every message should have a string msg of at most 500 characters
