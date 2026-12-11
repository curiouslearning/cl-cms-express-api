Feature: Schema apps and gameplay documents sort the same on every machine (spec 068, Git Issue #68)
  Apps are ordered by name then id, and gameplay documents by name, language, then id, with the shared root collation
  (`compareText`), never the host's locale. The scenarios replace the host's text comparison with a reversed one.

  Scenario: Apps are ordered by name, then id, whatever the host's locale
    Given the host compares text in reverse
    When I sort apps named "Zebra, alpha, Beta"
    Then the app names should be in the order "alpha, Beta, Zebra"

  Scenario: Gameplay documents are ordered by name, then language, whatever the host's locale
    Given the host compares text in reverse
    When I sort gameplay documents "levels/fr, levels/en, intro/sw"
    Then the documents should be in the order "intro/sw, levels/en, levels/fr"
