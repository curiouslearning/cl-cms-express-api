Feature: Same snapshot, same bytes (spec 031 US3, CLT-207)
  The same snapshot always gives byte-identical files, whatever the order of its languages, so preview equals publish.
  A snapshot that describes the spec 026 examples gives exactly those files.

  Scenario: Generating twice gives the same files (US3.1, AC7)
    Given the snapshot that describes the spec 026 examples, with a draft language too
    When the v2 files are generated twice
    Then both results should have the same paths in the same order and identical texts

  Scenario: The order of the snapshot's languages does not matter (US3.2, AC7)
    Given the snapshot that describes the spec 026 examples, with a draft language too
    When the v2 files are generated from it, from it reversed and from it shuffled
    Then all three results should have the same paths in the same order and identical texts

  Scenario: The spec 026 examples are reproduced byte for byte (US3.3, AC7 golden test)
    # The examples list Arabic then Spanish: the alphabetical order of spec 033 (CLT-264 AC4), unchanged from before.
    Given the snapshot that describes the spec 026 examples
    When the v2 files are generated
    Then the files should be "static/v2/languages/arabic.json, static/v2/languages/spanish.json, static/v2/index.json"
    And each file should equal the compact form of its spec 026 example

  Scenario: Every text is compact JSON (US3.4)
    Given the snapshot that describes the spec 026 examples
    When the v2 files are generated
    Then every text should be compact JSON with no newline
