Feature: One text order for the library (spec 019 T023)
  Lists are ordered with the root collation (`Intl.Collator('und')`, case and accents distinct), not the host's ICU
  locale, so the same data sorts the same on every machine.

  Scenario: Texts sort by the root collation, lower case before upper case
    When I sort the texts "B, b, ä, a, Z, é, e"
    Then the order should be "a, ä, b, B, e, é, Z"

  Scenario: Different texts never compare equal
    Then "a" and "A" should not compare equal
    And "e" and "é" should not compare equal
