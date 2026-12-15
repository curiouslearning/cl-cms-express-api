Feature: Language column defaults (spec 020, Git Issue #73)
  A row written without status, script and direction (by hand, or by an image from before migration 0021) reads as a
  draft in Latin, left to right: since migration 0035 the status default is what the API creates.

  Scenario: A row written without status, script and direction reads as draft, Latin and left to right
    Given a database at the head migration
    When a language row is inserted without status, script and direction
    Then it reads as status "draft", script "Latin" and direction "ltr"
