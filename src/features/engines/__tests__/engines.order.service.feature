Feature: Engines and slugs sort the same on every machine (spec 068, Git Issue #68)
  Engines, cores, engine slug reservations and core slug reservations are ordered with the shared root collation
  (`compareText`), never the host's locale. The scenarios replace the host's text comparison with a reversed one.

  Scenario: Engines and engine slug reservations are listed by slug, whatever the host's locale
    Given the host compares text in reverse
    When I list engines and engine slug reservations with the slugs "letter-trace, crwp, ftm"
    Then the engines should be in the order "crwp, ftm, letter-trace"
    And the engine slug reservations should be in the order "crwp, ftm, letter-trace"

  Scenario: Core slug reservations are listed by engine, then slug, whatever the host's locale
    Given the host compares text in reverse
    When I list the core slug reservations "ftm/b, crwp/the-cat, crwp/my-family, ftm/a"
    Then the core slug reservations should be in the order "crwp/my-family, crwp/the-cat, ftm/a, ftm/b"
