Feature: Pack versions the live and the recent revisions use (spec 035, CLT-213)
  A pack version is used by a revision when one of its recorded language files lists the version's id among an app's
  packs. "Recent" is the 10 highest-numbered revisions, whatever their state, plus the live revision when it is older.

  Scenario: Before any publish nothing is used
    Given the revisions:
      | number | state | packs |
    Then there should be no live revision number
    And the live revision should use no pack
    And the recent revisions should use no pack

  Scenario: The live revision's packs are used by the live and the recent revisions
    Given the revisions:
      | number | state     | packs                      |
      | 1      | published | en: engine-ftm lang-ftm-en |
      | 2      | published | en: engine-ftm lang-ftm-en2; es: engine-ftm lang-ftm-es |
    Then the live revision number should be 2
    And the live revision should use "engine-ftm, lang-ftm-en2, lang-ftm-es"
    And the recent revisions should use "engine-ftm, lang-ftm-en, lang-ftm-en2, lang-ftm-es"

  Scenario: Only the 10 highest-numbered revisions count (13 to 4), failed ones included, plus an older live one
    Given the revisions:
      | number | state     | packs     |
      | 1      | published | en: old-1 |
      | 2      | published | en: live  |
      | 3      | failed    | en: f3    |
      | 4      | failed    | en: f4    |
      | 5      | failed    | en: f5    |
      | 6      | failed    | en: f6    |
      | 7      | failed    | en: f7    |
      | 8      | failed    | en: f8    |
      | 9      | failed    | en: f9    |
      | 10     | failed    | en: f10   |
      | 11     | failed    | en: f11   |
      | 12     | failed    | en: f12   |
      | 13     | running   |           |
    Then the live revision number should be 2
    And the live revision should use "live"
    And the recent revisions should use "f10, f11, f12, f4, f5, f6, f7, f8, f9, live"

  Scenario: The index and revisions without files add nothing
    Given the revisions:
      | number | state     | packs             |
      | 1      | failed    |                   |
      | 2      | published | en: lang-ftm-en   |
    And revision 2 also recorded an index that names the pack "not-a-pack"
    Then the recent revisions should use "lang-ftm-en"

  Scenario: A publish running for less than 10 minutes is reported; an older one is not (T010)
    Given the revisions:
      | number | state     | packs           |
      | 1      | published | en: lang-ftm-en |
      | 2      | running   |                 |
    And the clock reads 09:05
    Then a publish should be reported as running
    Given the clock reads 09:11
    Then no publish should be reported as running
