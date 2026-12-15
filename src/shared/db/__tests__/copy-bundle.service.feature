Feature: The content bundle on disk (spec 084, Git Issue #84)

  Background:
    Given an empty bundle folder

  Scenario: A bundle written to a folder reads back and passes its checks
    Given the bundle holds 2 "languages" rows and the uploads file "words/w1/audio.mp3"
    When I check the bundle
    Then the check should pass
    And the "languages" rows should read back unchanged

  Scenario: A changed table file is named
    Given the bundle holds 2 "languages" rows and the uploads file "words/w1/audio.mp3"
    And the bundle's "languages" table file is changed
    When I check the bundle
    Then the check should fail with exit code 1 naming "table languages"

  Scenario: A changed media file is named
    Given the bundle holds 2 "languages" rows and the uploads file "words/w1/audio.mp3"
    And the bundle's uploads file "words/w1/audio.mp3" is changed
    When I check the bundle
    Then the check should fail with exit code 1 naming "uploads file words/w1/audio.mp3"

  Scenario: A missing media file is named
    Given the bundle holds 2 "languages" rows and the uploads file "words/w1/audio.mp3"
    And the bundle's uploads file "words/w1/audio.mp3" is deleted
    When I check the bundle
    Then the check should fail with exit code 1 naming "uploads file words/w1/audio.mp3"

  Scenario Outline: A key that is not a valid store key never becomes a path
    When I ask for the bundle path of the <store> key "<key>"
    Then it should be refused

    Examples:
      | store   | key                  |
      | uploads | ../etc/passwd        |
      | uploads | words/../../x        |
      | content | static/../../x       |
      | content | zips/not-static.zip  |

  Scenario: A manifest of another format is refused
    Given the bundle's manifest says format "something-else"
    When I check the bundle
    Then the check should fail with exit code 1 naming "bundle.json"

  Scenario: A folder without a manifest is refused
    When I check the bundle
    Then the check should fail with exit code 1 naming "bundle.json"

  Scenario: A version 1 bundle is refused (Git Issue #105)
    Given the bundle holds 2 "languages" rows and the uploads file "words/w1/audio.mp3"
    And the bundle's manifest says version 1
    When I check the bundle
    Then the check should fail with exit code 1 naming "version 1"

  Scenario: A table digest that does not match the table's rows is named (Git Issue #105, finding (d))
    Given the bundle holds 2 "languages" rows and the uploads file "words/w1/audio.mp3"
    And the bundle's manifest records another digest for "languages"
    When I check the bundle
    Then the check should fail with exit code 1 naming "table languages"

  Scenario: The row digest does not depend on the order of rows or keys (Git Issue #105, finding (d))
    Then the digest of '[{"a":1,"b":{"x":1,"y":2}},{"a":3}]' should equal the digest of '[{"a":3},{"b":{"y":2,"x":1},"a":1}]'
    And the digest of '[{"a":1,"b":2}]' should differ from the digest of '[{"a":1,"b":3}]'
