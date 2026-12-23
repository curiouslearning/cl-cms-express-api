Feature: Log redaction and levels

  Scenario Outline: Secrets are redacted from log text
    Then redacting "<input>" should give "<output>"

    Examples:
      | input                                                        | output                                  |
      | token crmcp_0123456789abcdef0123456789abcdef0123456789abcdef | token crmcp_[redacted]                  |
      | GET /api/previews/AbCdEfGhIjKlMnOpQrStUvWxYz0123456789_-abcde/game.js | GET /api/previews/[redacted]/game.js |
      | nothing to hide                                              | nothing to hide                         |

  Scenario: Nested fields are redacted too
    Then redacting a record with the nested value "crmcp_abcdef" should hide it

  Scenario: The level filters what is written
    Given a logger at level "warn"
    When it logs "a" at "info", "b" at "warn" and "c" at "error"
    Then it should have written "b, c"

  Scenario Outline: Preview tokens are redacted whatever the case or encoding of the path
    Then redacting the request path "<path>" should give "<output>"

    Examples:
      | path                                                                   | output                               |
      | /API/PREVIEWS/AbCdEfGhIjKlMnOpQrStUvWxYz0123456789_-abcde/             | /api/previews/[redacted]/            |
      | /api/previews/%41bCdEfGhIjKlMnOpQrStUvWxYz0123456789_-abcde/game.js    | /api/previews/[redacted]/game.js     |
      | /api%2Fpreviews%2FAbCdEfGhIjKlMnOpQrStUvWxYz0123456789_-abcde%2Fgame.js | /api/previews/[redacted]/game.js    |
      | /api/previews/%E0%A4%A/broken                                          | /api/previews/[redacted]/broken      |

  Scenario Outline: Preview tokens stay hidden in partly malformed, double-encoded or doubled-slash paths
    Then redacting the request path "<path>" should give "<output>"

    Examples:
      | path                                                                    | output                         |
      | /api%2Fpreviews%2FAbCdEfGhIjKlMnOpQrStUvWxYz0123456789_-abcde/%ZZ        | /api/previews/[redacted]/%ZZ   |
      | /api%252Fpreviews%252FAbCdEfGhIjKlMnOpQrStUvWxYz0123456789_-abcde        | /api/previews/[redacted]       |
      | /api//previews/AbCdEfGhIjKlMnOpQrStUvWxYz0123456789_-abcde/              | /api/previews/[redacted]/      |

  Scenario Outline: Anything shaped like a token is redacted from every logged string
    Then redacting "<input>" should give "<output>"

    Examples:
      | input                                                            | output                                    |
      | Failed to decode param 'AbCdEfGhIjKlMnOpQrStUvWxYz0123456789_-abcde%E0' | Failed to decode param '[redacted]%E0' |
      | key=AbCdEfGhIjKlMnOpQrStUvWxYz012345                             | key=[redacted]                            |
      | key=AbCdEfGhIjKlMnOpQrStUvWxYz01234                              | key=AbCdEfGhIjKlMnOpQrStUvWxYz01234       |
      | /api/content-items/c0000000-0000-4000-8000-000000000003          | /api/content-items/c0000000-0000-4000-8000-000000000003 |

  Scenario Outline: Odd path shapes never let a preview token through
    Then redacting the request path "<path>" should hide "AbCdEfGhIjKlMnOpQrStUvWxYz0123456789_-abcde"

    Examples:
      | path                                                                  |
      | /api%2Fpreviews%2FAbCdEfGhIjKlMnOpQrStUvWxYz0123456789_-abcde%ZZ      |
      | /api%5Cpreviews%5CAbCdEfGhIjKlMnOpQrStUvWxYz0123456789_-abcde         |
      | /api/./previews/AbCdEfGhIjKlMnOpQrStUvWxYz0123456789_-abcde           |
      | /api/x/../previews/AbCdEfGhIjKlMnOpQrStUvWxYz0123456789_-abcde        |
      | /api/previews/%20AbCdEfGhIjKlMnOpQrStUvWxYz0123456789_-abcde          |
      | /api/previews/"AbCdEfGhIjKlMnOpQrStUvWxYz0123456789_-abcde            |

  Scenario Outline: A preview token encoded many levels deep is still hidden
    Then redacting the request path "<template>" with "<inner>" encoded <levels> levels deep should hide it

    Examples:
      | template               | inner                                                     | levels |
      | /api%2Fpreviews%2F{x}%ZZ | AbCdEfGhIjKlMnOpQrStUvWxYz0123456789_-abcde             | 1      |
      | /api/previews/{x}/     | AbCdEfGhIjKlMnOpQrStUvWxYz0123456789_-abcde               | 6      |
      | /{x}                   | api/previews/AbCdEfGhIjKlMnOpQrStUvWxYz0123456789_-abcde  | 7      |
      | /api/previews/{x}%ZZ   | AbCdEfGhIjKlMnOpQrStUvWxYz0123456789_-abcde               | 6      |
      | /api/previews/{x}      | AbCdEfGhIjKlMnOpQrStUvWxYz0123456789_-abcde               | 40     |

  Scenario: A path still changing after the last decoding pass is replaced whole
    Then redacting the request path "/api/previews/{x}" with "AbCdEfGhIjKlMnOpQrStUvWxYz0123456789_-abcde" encoded 70 levels deep should be replaced whole

  Scenario Outline: Logged paths keep long slugs but still hide token-shaped segments
    Then redacting the request path "<path>" should give "<output>"

    Examples:
      | path                                                                     | output                                                          |
      | /api/engines/feed-the-monster-extended-edition-for-classroom-26          | /api/engines/feed-the-monster-extended-edition-for-classroom-26 |
      | /api/engines/feedthemonsterextendededitionforclassroom2026               | /api/engines/feedthemonsterextendededitionforclassroom2026      |
      | /api/content-items/c0000000-0000-4000-8000-000000000003                  | /api/content-items/c0000000-0000-4000-8000-000000000003         |
      | /api/engines/AbCdEfGhIjKlMnOpQrStUvWxYz0123456789_-abcde                 | /api/engines/[redacted]                                         |
      | /api/engines/abcdefghijklmnopqrstuvwxyz0123456789_abcde                  | /api/engines/[redacted]                                         |

  Scenario: A logged request id is kept as sent, while other fields still hide token shapes
    Then a logger writing the request id "0af7651916cd43dd8448eb211c80319c-b7ad6b7169203331" and the note "AbCdEfGhIjKlMnOpQrStUvWxYz0123456789" should keep the id and hide the note

  Scenario Outline: Firebase ID tokens (JWTs) are redacted, even when every segment is short
    Then redacting "<input>" should give "<output>"

    Examples:
      | input                                                            | output                          |
      | eyJhbGciOiJSUzI1NiJ9.eyJzdWIiOiJ4In0.c2ln                        | [redacted-jwt]                  |
      | idToken=eyJhbGciOiJSUzI1NiJ9.eyJzdWIiOiJ4In0.c2ln-_x end         | idToken=[redacted-jwt] end      |
      | unsigned eyJhbGciOiJub25lIn0.eyJzdWIiOiJ4In0. token              | unsigned [redacted-jwt] token   |
      | version 1.2.3 of eyes.json                                       | version 1.2.3 of eyes.json      |

  Scenario Outline: A field named idToken is hidden whole, whatever it holds
    Then redacting a record whose field "<field>" holds "<value>" should show "<shown>"

    Examples:
      | field   | value              | shown          |
      | idToken | not-even-a-jwt     | [redacted]     |
      | idToken |                    | [redacted]     |
      | note    | not-even-a-jwt     | not-even-a-jwt |

  Scenario: The stack of a database error does not carry its message
    Given a database error whose message quotes the statement for "alice@example.org"
    When its log fields are built with the stack
    Then the logged error should not contain "alice@example.org"
    And the logged error should have a stack that starts at its first frame

  Scenario: An error whose message is logged keeps its stack as it is
    Given an error whose message is "plain failure"
    When its log fields are built with the stack
    Then the logged error should contain "plain failure"
    And the logged error should have a stack

  Scenario: The query builder's error around a driver error is logged by its names and codes, never its values (Git Issue #149)
    Given the query builder's error around a driver error, for a query with the parameter "alice@example.org", where:
      | field      | value                                           |
      | severity   | ERROR                                           |
      | code       | 23505                                           |
      | routine    | _bt_check_unique                                |
      | table      | users                                           |
      | column     | email                                           |
      | constraint | users_email_unique                              |
      | detail     | Key (email)=(alice@example.org) already exists. |
      | hint       | Look at alice@example.org                       |
    When its log fields are built with the stack
    Then the logged error without its stack should be {"name":"DrizzleQueryError","code":"23505","routine":"_bt_check_unique","table":"users","column":"email","constraint":"users_email_unique"}
    And the logged error should not contain "alice@example.org"
    And the logged error should have a stack that starts at its first frame

  Scenario: A database error placed in any log field is logged the same way (Git Issue #149)
    Given the query builder's error around a driver error, for a query with the parameter "alice@example.org", where:
      | field    | value                                           |
      | severity | ERROR                                           |
      | code     | 23505                                           |
      | detail   | Key (email)=(alice@example.org) already exists. |
    When a logger writes it in the field "cause"
    Then the written line's field "cause" should be {"name":"DrizzleQueryError","code":"23505"}
    And the written line should not contain "alice@example.org"

  Scenario Outline: A language app key keeps its long slugs in a log line, but a token-shaped part is still hidden (CLT-236)
    Then redacting a record whose field "appKey" holds "<value>" should show "<shown>"

    Examples:
      | value                                            | shown                                            |
      | crwp:the-very-hungry-caterpillar-goes-home-again | crwp:the-very-hungry-caterpillar-goes-home-again |
      | feed-the-monster-extended-edition-for-classroom  | feed-the-monster-extended-edition-for-classroom  |
      | crwp:AbCdEfGhIjKlMnOpQrStUvWxYz0123456789_-abcde | crwp:[redacted]                                  |
      | crwmcp_abcdefghijklmnopqrstuvwxyz0123456789abcd  | [redacted]                                       |

  Scenario Outline: An MCP tool name stays readable in a log line however long, but a secret in the field is still hidden (Git Issue #55)
    Then redacting a record whose field "tool" holds "<value>" should show "<shown>"

    Examples:
      | value                                          | shown                             |
      | library_list_ui_text_to_translate              | library_list_ui_text_to_translate |
      | app_contents_copy_to_language                  | app_contents_copy_to_language     |
      | AbCdEfGhIjKlMnOpQrStUvWxYz0123456789_-abcde    | [redacted]                        |
      | crmcp_abcdefghijklmnopqrstuvwxyz0123456789abcd | crmcp_[redacted]                  |

  Scenario: Every key of a list of language app keys is redacted the same way (CLT-236)
    Then redacting a record whose field "appKey" holds the list ["ftm","crwp:the-very-hungry-caterpillar-goes-home-again","AbCdEfGhIjKlMnOpQrStUvWxYz0123456789_-abcde"] should show ["ftm","crwp:the-very-hungry-caterpillar-goes-home-again","[redacted]"]
