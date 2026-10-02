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
