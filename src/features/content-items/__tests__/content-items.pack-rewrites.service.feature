Feature: The POC's pack rewrites (spec 028 FR-008, SC-002)
  The entry index.html gets document-relative paths and root-level or static/js/ webpack bundles get the public path
  "./", byte for byte what the POC produced (golden files in fixtures/pack-rewrites, made with the POC's own code).

  Scenario Outline: Each golden input, rewritten by the port, equals the POC's output byte for byte
    Given the golden pack "fixtures/pack-rewrites"
    Then the stored bytes of "<path>" should equal the POC's expected file
    And "<path>" should be <changed>

    Examples:
      | path                  | changed   |
      | index.html            | rewritten |
      | feedTheMonster.js     | rewritten |
      | static/js/main.abc.js | rewritten |
      | ftm/nested.js         | unchanged |
      | plain.js              | unchanged |

  Scenario Outline: The entry page is the POC's choice
    Then the entry page of "<paths>" should be "<entry>"

    Examples:
      | paths                                | entry       |
      | a/index.html, index.html             | index.html  |
      | game/Index.HTML                      | game/Index.HTML |
      | bb/index.html, a/index.html          | a/index.html |
      | app.js, img/x.png                    |             |

  Scenario Outline: Only root-level and static/js/ bundles are public path candidates
    Then "<path>" should <be> a public path candidate

    Examples:
      | path           | be     |
      | app.js         | be     |
      | static/js/x.js | be     |
      | ftm/x.js       | not be |
      | x.js.map       | not be |
      | x.css          | not be |

  Scenario: The rewrite version is the POC's
    Then the pack patch version should be "2"

  Scenario: The entry page is decoded and written back even when nothing changes, as in the POC
    Then rewriting "index.html" holding "<p>no paths</p>" as the entry page should give "<p>no paths</p>"
    And rewriting "other.html" holding "<a href=\"/x\">" should keep the ZIP's bytes
