Feature: The order of the index's languages (spec 033, CLT-264)

  One rule, `compareIndexLanguages`: by `englishName` ignoring case and accents, then by `code`. The validator checks
  it and the generator sorts with it. A language is written "code:englishName"; "\uXXXX" is that character.

  Scenario Outline: Languages sort alphabetically, whatever their case and accents (US1.1, US1.2, AC1, AC5)
    Given the index languages "<languages>"
    When they are sorted with the order rule, from that order, reversed and rotated
    Then every result should be "<sorted>"

    Examples:
      | languages                                             | sorted               |
      | zu:Zulu, xh:isiZulu, af:afrikaans, en:English         | af, en, xh, zu       |
      | zu:Zulu, ee:Éwé, frr:Öömrang, om:Oromo, en:English    | en, ee, frr, om, zu  |
      | ang:Old English, sat:Ol Chiki, or:Odia, ood:O'odham   | ood, or, sat, ang    |
      | zu:Zulu, el:Ελληνικά, en:English                      | en, zu, el           |
      | b:Twin, a:Twin, sw:Swahili                            | sw, a, b             |

  Scenario Outline: Names that differ only by case or accents are the same name, so the code decides (US1.3, US1.4, AC1, AC5)
    Then the order rule should put "<first>" before "<second>"

    Examples:
      | first                 | second    |
      | a:Twin                | b:Twin    |
      | zu-a:zulu             | zu-b:Zulu |
      | zu-a:Zulu             | zu-b:zulu |
      | ee-a:Éwé              | ee-b:Ewe  |
      | ee-a:Ewe              | ee-b:Éwé  |
      | ee-a:E\u0301we\u0301  | ee-b:Éwé  |
      | frr-a:Öömrang         | frr-b:oomrang |
      | de-a:Straße           | de-b:Strasse  |

  Scenario: The same name and the same code are equal (FR-006)
    Then the order rule should find "zu:Zulu" and "zu:ZÛLU" equal

  Scenario: The rule is fixed to English alphabetical rules, not the server's language settings (US3.3, AC2, C-002)
    Then the runtime should provide the "en" collation
    # In Turkish "I" and "i" are different letters and dotless "ı" comes before "i"; in English they are not and it does not.
    And the order rule should put "a:I" before "b:i"
    And the order rule should put "a:i" before "b:I"
    And the order rule should put "z:i" before "a:\u0131"

  Scenario: A list sorted with the rule passes the validator (US3.1, AC3)
    Given the index languages "zu-b:Zulu, zu-a:zulu, ee:Éwé, frr:Öömrang, om:Oromo, en:English, af:afrikaans, xh:isiZulu, el:Ελληνικά"
    When they are sorted with the order rule, from that order, reversed and rotated
    Then every result should be "af, en, ee, xh, frr, om, zu-a, zu-b, el"
    And an index listing them in that order should be valid
