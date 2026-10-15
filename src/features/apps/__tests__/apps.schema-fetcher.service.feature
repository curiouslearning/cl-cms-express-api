Feature: Fetching an app's schema from the app
  The API loads an app's content schema from <app url>/content-schema.json (contract v2 §4): a credential-free GET,
  at most 3 redirects and only to http(s), a 10 s deadline, a 5 MB cap, a 2xx answer whose body is a JSON object.
  Every problem is a SchemaFetchError naming the reason. These scenarios use a stubbed fetch; nothing reaches the
  network.

  Scenario Outline: The schema URL is derived from the app URL
    Then the schema URL of "<app url>" should be "<schema url>"

    Examples:
      | app url                       | schema url                                         |
      | http://localhost:8080/        | http://localhost:8080/content-schema.json          |
      | http://localhost:8080         | http://localhost:8080/content-schema.json          |
      | https://x.org/ftm?x=1         | https://x.org/ftm/content-schema.json              |
      | https://x.org/ftm/#levels     | https://x.org/ftm/content-schema.json              |
      | https://x.org/games/ftm/?a=b#c | https://x.org/games/ftm/content-schema.json       |
      | http://localhost:8080/index.html?x=1#y | http://localhost:8080/content-schema.json  |
      | https://x.org/a/b.html        | https://x.org/a/content-schema.json                |
      | https://x.org/v1.2/           | https://x.org/v1.2/content-schema.json             |
      | https://x.org/ftm.v2          | https://x.org/content-schema.json                  |

  Scenario: A JSON object is returned, fetched with a credential-free GET
    Given "https://games.test/content-schema.json" answers 200 with the body {"x-schema-version":"1.0.0","type":"object"}
    When I fetch the schema from "https://games.test/content-schema.json"
    Then the fetched schema should be {"x-schema-version":"1.0.0","type":"object"}
    And 1 request should have been made
    And every request should be a credential-free GET asking for JSON, following no redirect by itself

  Scenario: Up to 3 redirects are followed, relative locations resolved
    Given "https://a.test/content-schema.json" redirects with 301 to "https://b.test/s.json"
    And "https://b.test/s.json" redirects with 302 to "/moved/s.json"
    And "https://b.test/moved/s.json" redirects with 307 to "http://c.test/final.json"
    And "http://c.test/final.json" answers 200 with the body {"x-schema-version":"2.0.0"}
    When I fetch the schema from "https://a.test/content-schema.json"
    Then the fetched schema should be {"x-schema-version":"2.0.0"}
    And the requested URLs should be "https://a.test/content-schema.json, https://b.test/s.json, https://b.test/moved/s.json, http://c.test/final.json"

  Scenario: A fourth redirect is refused
    Given "https://a.test/1" redirects with 308 to "https://a.test/2"
    And "https://a.test/2" redirects with 303 to "https://a.test/3"
    And "https://a.test/3" redirects with 302 to "https://a.test/4"
    And "https://a.test/4" redirects with 302 to "https://a.test/5"
    When I fetch the schema from "https://a.test/1"
    Then the fetch should fail with "more than 3 redirects"
    And 4 requests should have been made

  Scenario Outline: Bad redirects are refused
    Given "https://a.test/s.json" redirects with 302 to "<location>"
    When I fetch the schema from "https://a.test/s.json"
    Then the fetch should fail with "<reason>"

    Examples:
      | location              | reason                         |
      | ftp://files.test/s    | redirect to a non-http(s) URL  |
      | file:///etc/passwd    | redirect to a non-http(s) URL  |
      | http://[bad           | redirect to an invalid URL     |

  Scenario: A redirect without a Location header is refused
    Given "https://a.test/s.json" redirects with 302 and no Location
    When I fetch the schema from "https://a.test/s.json"
    Then the fetch should fail with "redirect (HTTP 302) without a Location header"

  Scenario Outline: A URL that is not http(s) is refused before fetching
    When I fetch the schema from "<url>"
    Then the fetch should fail with "<reason>"
    And 0 requests should have been made

    Examples:
      | url                       | reason                 |
      | ftp://games.test/s        | not an http(s) URL     |
      | not a url                 | not an http(s) URL     |
      | http://u:pw@games.test/s  | a URL with credentials |

  Scenario Outline: Answers that are not a usable schema document fail
    Given "https://a.test/s.json" answers <status> with the body <body>
    When I fetch the schema from "https://a.test/s.json"
    Then the fetch should fail with "<reason>"

    Examples:
      | status | body              | reason                          |
      | 404    | {"error":"gone"}  | HTTP 404                        |
      | 500    | oops              | HTTP 500                        |
      | 304    |                   | HTTP 304                        |
      | 200    | <html></html>     | the response is not valid JSON  |
      | 200    | [1,2]             | the response is not a JSON object |
      | 200    | null              | the response is not a JSON object |
      | 200    | "text"            | the response is not a JSON object |

  Scenario: A declared size over the cap fails before the body is read
    Given "https://a.test/s.json" answers 200 declaring 5242881 bytes
    When I fetch the schema from "https://a.test/s.json"
    Then the fetch should fail with "larger than 5 MB"
    And the body should not have been read

  Scenario: A body that grows past the cap is cut off
    Given "https://a.test/s.json" answers 200 with an endless body
    When I fetch the schema from "https://a.test/s.json" with a cap of 1000 bytes
    Then the fetch should fail with "larger than 1000 bytes"
    And the endless body should have been cancelled

  Scenario: A body exactly at the cap is read
    Given "https://a.test/s.json" answers 200 with a JSON object of exactly 1000 bytes
    When I fetch the schema from "https://a.test/s.json" with a cap of 1000 bytes
    Then the fetched schema should have the key "pad"

  Scenario: No answer before the deadline fails
    Given "https://a.test/s.json" never answers
    When I fetch the schema from "https://a.test/s.json" with a 20 ms deadline
    Then the fetch should fail with "no answer within 0.02 s"

  Scenario: A network error fails with its cause
    Given "https://a.test/s.json" fails with a network error "connect ECONNREFUSED"
    When I fetch the schema from "https://a.test/s.json"
    Then the fetch should fail with "the request failed (fetch failed: connect ECONNREFUSED)"

  Scenario: A refused connection to a dual-stack host names the first attempt
    Given "http://localhost:8080/content-schema.json" fails with refused connections to "::1:8080" and "127.0.0.1:8080"
    When I fetch the schema from "http://localhost:8080/content-schema.json"
    Then the fetch should fail with "the request failed (fetch failed: connect ECONNREFUSED ::1:8080)"

  Scenario: A cause without a message is named by its code
    Given "https://a.test/s.json" fails with a cause that only has the code "ECONNRESET"
    When I fetch the schema from "https://a.test/s.json"
    Then the fetch should fail with "the request failed (fetch failed: ECONNRESET)"

  Scenario Outline: A redirect to a URL with credentials is refused without naming it
    Given "https://a.test/s.json" redirects with 302 to "<location>"
    When I fetch the schema from "https://a.test/s.json"
    Then the fetch should fail with "redirected to a URL with credentials"
    And the failure reason should not contain "secret"
    And the requested URLs should be "https://a.test/s.json"

    Examples:
      | location                          |
      | http://u:secret@127.0.0.1/        |
      | https://secret@b.test/s.json      |
      | //u:secret@b.test/s.json          |

  Scenario: A network error that quotes a URL with credentials is reported without them
    Given "https://a.test/s.json" fails with a network error "Request cannot be constructed from a URL that includes credentials: http://u:secret@127.0.0.1/x"
    When I fetch the schema from "https://a.test/s.json"
    Then the fetch should fail with "http://127.0.0.1/x"
    And the failure reason should not contain "secret"
