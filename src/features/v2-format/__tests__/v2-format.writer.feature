Feature: The writer's checks beyond JSON Schema (spec 026, CLT-202 AC2, AC6)

  Scenario: Languages out of order are refused
    Given an index with the languages "spanish:Spanish, arabic:Arabic"
    Then validating the index should fail at "/languages/1" with "sorted by englishName, then code"

  Scenario: Languages with the same English name are sorted by code
    Given an index with the languages "arabic:Arabic, ar-eg:Arabic"
    Then validating the index should fail at "/languages/1" with "sorted by englishName, then code"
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
