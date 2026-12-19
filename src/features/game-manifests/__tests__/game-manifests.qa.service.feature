Feature: The QA location (#122)
  Promoting a manifest to QA writes its file where only a QA build of the parent app is pointed: under one root of the
  content bucket (default `static/qa`), never under the live files' `static/v2/`. The file is a v2 language file made
  from the manifest the way Publish makes one, its `revision` the manifest's version; the index lists the manifests in
  QA. The reading contract is to be confirmed with the parent app team. The clock reads 2026-12-19 09:00 UTC.

  Background:
    Given the language "sw" (Swahili), still a draft
    And the ready packs of Feed The Monster and The Cat in "sw"
    And the manifest "m-1" of "sw", a study named "Reading study" at version 3, holding "ftm, crwp:the-cat"

  Scenario: The file is the manifest's language file, written under the QA root only
    When the QA location writes "m-1"
    Then the content store should hold "static/qa/manifests/m-1.json" typed "application/json" with Cache-Control "no-cache"
    And the QA file of "m-1" should be a v2 language file of "sw" at revision 3 listing "ftm::sw, crwp:the-cat::sw"
    And nothing under "static/v2/" should have been written

  Scenario: The index lists the manifests in QA, in list order
    Given the manifests in QA are "m-1"
    When the QA index is rewritten
    Then the QA index should list "m-1" at "static/qa/manifests/m-1.json" with the version 3, updated at 09:00
    Given the manifests in QA are ""
    When the QA index is rewritten
    Then the QA index should list nothing

  Scenario: Removing deletes the file; removing it again is fine
    Given "m-1" is written to the QA location
    When the QA location removes "m-1"
    Then the content store should not hold "static/qa/manifests/m-1.json"
    When the QA location removes "m-1"
    Then the content store should not hold "static/qa/manifests/m-1.json"

  Scenario: A manifest with no game that would ship has no file to write
    Given every game of "m-1" is switched off
    When the QA location writes "m-1"
    Then it should raise the refusal "NOTHING_TO_PROMOTE"

  Scenario: A storage failure is a 503 and writes nothing
    Given the content store fails to write
    When the QA location writes "m-1"
    Then it should raise a 503 "SERVICE_UNAVAILABLE"

  Scenario Outline: The QA root is checked: never inside the live files, always a content key
    Then the QA root "<root>" should be <answer>

    Examples:
      | root           | answer  |
      | static/qa      | taken   |
      | static/qa-2026 | taken   |
      | static/v2      | refused |
      | static/v2/qa   | refused |
      | qa             | refused |
      | static/qa/     | refused |
      | static/../v2   | refused |
