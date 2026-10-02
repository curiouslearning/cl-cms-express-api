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
