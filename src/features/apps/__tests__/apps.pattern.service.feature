Feature: Pattern safety of schema definitions (spec 017, contract §3.3)
  A pattern compiles as a JavaScript regular expression with the `u` flag (as Ajv 2020 compiles it), has at most 512
  characters, and passes a conservative check against catastrophic backtracking: no quantifier with an upper bound
  above 1 on a group holding such a quantifier or an alternation, and no backreference.

  Scenario Outline: Safe patterns pass, FTM's two included
    When I check the pattern "<pattern>"
    Then the pattern should be accepted

    Examples:
      | pattern                   |
      | ^\s*https?://\S+$         |
      | ^-?[0-9]+$                |
      | [a+]+                     |
      | \(a+\)+                   |
      | (ab)+                     |
      | (a{0,1})+                 |
      | (a?)+                     |
      | (?:a\|b)c+                |
      | ^\p{L}+$                  |
      | \u{1F600}{2,}             |
      | x{3}                      |
      | (?<year>\d{4})-(?<m>\d\d) |
      | [(]+[)]*                  |

  Scenario Outline: Patterns that do not compile with the u flag, or are too long, are PATTERN_INVALID
    When I check the pattern "<pattern>"
    Then the pattern should be refused as "PATTERN_INVALID" mentioning "<reason>"

    Examples:
      | pattern   | reason             |
      | (unclosed | regular expression |
      | \q        | regular expression |
      | {{513 a}} | 512 characters     |

  Scenario: A pattern of exactly 512 characters is accepted
    When I check the pattern "{{512 a}}"
    Then the pattern should be accepted

  Scenario Outline: Patterns that can backtrack catastrophically are PATTERN_UNSAFE
    When I check the pattern "<pattern>"
    Then the pattern should be refused as "PATTERN_UNSAFE" mentioning "<reason>"

    Examples:
      | pattern      | reason             |
      | (a+)+        | another repetition |
      | (\w*)*       | another repetition |
      | (?:x{2,})+   | another repetition |
      | (a\|ab)*     | alternation        |
      | (\d+){2,}    | another repetition |
      | ((a\|b)c)+   | alternation        |
      | (x(y+))*?    | another repetition |
      | (a)\1        | backreferences     |
      | (?<n>a)\k<n> | backreferences     |
