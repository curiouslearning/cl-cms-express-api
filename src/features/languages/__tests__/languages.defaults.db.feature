Feature: Language columns added by migration 0021 (spec 020)
  The previous API image knows nothing of status, script and direction; its writes must still work on the new schema.

  Scenario: A row written without the new columns reads as active, Latin and left to right
    Given a database at the head migration
    When a language row is inserted without status, script and direction
    Then it reads as status "active", script "Latin" and direction "ltr"
