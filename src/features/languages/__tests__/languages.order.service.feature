Feature: Languages sort the same on every machine (spec 068, Git Issue #68)
  Languages are listed by code with the shared root collation (`compareText`), never the host's locale. The scenarios
  replace the host's text comparison with a reversed one, as a host with another locale might sort.

  Scenario: Languages are listed by code in the root collation, whatever the host's locale
    Given the host compares text in reverse
    When I list the languages "sw, en, fr, ar"
    Then the codes should be in the order "ar, en, fr, sw"
