Feature: The writer's checks beyond JSON Schema (spec 026, CLT-202 AC2, AC6)

  Scenario: Languages out of order are refused
    Given an index with the languages "spanish:Spanish, arabic:Arabic"
    Then validating the index should fail at "/languages/1" with "sorted by englishName (ignoring case and accents), then code"

  Scenario: Languages with the same English name are sorted by code
    Given an index with the languages "arabic:Arabic, ar-eg:Arabic"
    Then validating the index should fail at "/languages/1" with "sorted by englishName (ignoring case and accents), then code"
    Given an index with the languages "ar-eg:Arabic, arabic:Arabic, spanish:Spanish"
    Then the index should be valid

  Scenario Outline: An app id must be built from its own fields
    Given the example language file "spanish"
    When app <app> has the id "<id>"
    Then validating the language file should fail at "/apps/<app>/id" with "must be \"<expected>\""

    Examples:
      | app | id                       | expected                 |
      | 0   | ftm::french              | ftm::spanish             |
      | 0   | crwp::spanish            | ftm::spanish             |
      | 1   | crwp::spanish            | crwp:my-family::spanish  |
      | 1   | crwp:cat::spanish        | crwp:my-family::spanish  |

  Scenario: Schema problems are reported before the writer's checks
    Given an index with the languages "spanish:Spanish, arabic:Arabic"
    When its revision is 0
    Then validating the index should fail at "/revision" only

  Scenario: English names sort alphabetically, whatever their case (spec 033 US2.1, CLT-264)
    Given an index with the languages "af:afrikaans, zu:Zulu"
    Then the index should be valid
    Given an index with the languages "zu:Zulu, af:afrikaans"
    Then validating the index should fail at "/languages/1" with "sorted by englishName (ignoring case and accents), then code"

  Scenario: An accented first letter sorts with its plain letter (spec 033 US2.2, US2.3, CLT-264)
    Given an index with the languages "en:English, ee:Éwé, zu:Zulu"
    Then the index should be valid
    Given an index with the languages "or:Odia, frr:Öömrang, om:Oromo"
    Then the index should be valid
    Given an index with the languages "en:English, zu:Zulu, ee:Éwé"
    Then validating the index should fail at "/languages/2" with "sorted by englishName (ignoring case and accents), then code"

  Scenario: English names that differ only by case or accents are sorted by code (spec 033 US2.5, CLT-264)
    Given an index with the languages "ee-b:Ewe, ee-a:Éwé"
    Then validating the index should fail at "/languages/1" with "sorted by englishName (ignoring case and accents), then code"
    Given an index with the languages "ee-a:Éwé, ee-b:Ewe, zu-a:zulu, zu-b:Zulu"
    Then the index should be valid
    Given an index with the languages "zu-b:Zulu, zu-a:zulu"
    Then validating the index should fail at "/languages/1" with "sorted by englishName (ignoring case and accents), then code"

  Scenario: A language code listed twice is refused, even when the copies are apart
    Given an index with the languages "arabic:Arabic, ar-eg:Egyptian Arabic, arabic:Zulu"
    Then validating the index should fail at "/languages/2/code" with "duplicate code \"arabic\" (also at /languages/0)"

  Scenario: An app listed twice in a language file is refused, even when the copies are apart
    Given the example language file "spanish"
    When app 0 is listed again at the end
    Then validating the language file should fail at "/apps/2/id" with "duplicate id \"ftm::spanish\" (also at /apps/0)"

  Scenario: Assets out of order are refused (CLT-130)
    Given the example language file "spanish"
    When asset 0 is moved to the end
    Then validating the language file should fail at "/assets/2" with "assets must be sorted by key"

  Scenario: An asset listed twice is refused, even when the copies are apart (CLT-130)
    Given the example language file "spanish"
    When asset 0 is listed again at the end
    Then validating the language file should fail at "/assets/3/key" with "duplicate key \"spanish.grapheme.a\" (also at /assets/0)"
