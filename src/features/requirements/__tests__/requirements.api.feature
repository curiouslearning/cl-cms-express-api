Feature: Requirements lists through HTTP (CLT-129, Git Issue #72)
  Every requirements route, as the web app's Asset requirements pages call it, on the in-memory stores (npm test) and
  on Postgres (npm run test:db). Each route exists for an engine's own list (/api/requirements/crwp) and for one book's
  list (/api/requirements/crwp/cores/the-cat): 18 operations. Reading and checking are for anyone signed in; saving,
  activating, dry runs and imports are for admins. In the fixtures Curious Reader (crwp) has the book "the-cat" and no
  list until an admin saves one.

  Scenario Outline: Anyone signed in reads the list, the versions, one version, the log and a check
    Given I am signed in as <role>
    When I GET "<base>/versions"
    Then the response status should be 200
    And the response field "versions" should be a list of 0 items
    When I GET "<base>/log"
    Then the response status should be 200
    And the response field "entries" should be a list of 0 items
    When I GET "<base>/check?language=en"
    Then the response status should be 200
    And the response field "status" should equal "no-requirements"
    Given I am signed in as an admin
    And I send POST "<base>" with the body {"note":"First list","rules":[{"key":"letters","label":"Letters","assetType":"grapheme","filter":{},"minCount":1}]}
    Given I am signed in as <role>
    When I GET "<base>"
    Then the response status should be 200
    And the response field "revision" should equal 1
    When I GET "<base>/versions/1"
    Then the response status should be 200
    And the response field "revision" should equal 1

    Examples:
      | role          | base                                 |
      | an admin      | /api/requirements/crwp               |
      | an admin      | /api/requirements/crwp/cores/the-cat |
      | an editor     | /api/requirements/crwp               |
      | an editor     | /api/requirements/crwp/cores/the-cat |
      | a contributor | /api/requirements/crwp               |
      | a contributor | /api/requirements/crwp/cores/the-cat |

  Scenario Outline: Only an admin saves, activates, dry-runs or imports
    Given I am signed in as <role>
    When I send <method> "<path>" with the body <body>
    Then the response status should be 403

    Examples:
      | role          | method | path                                                     | body                                                                                                                            |
      | an editor     | POST   | /api/requirements/crwp                                   | {"note":"Reader","rules":[{"key":"letters","label":"Letters","assetType":"grapheme","filter":{},"minCount":1}]}                 |
      | an editor     | POST   | /api/requirements/crwp/versions/1/activate               | none                                                                                                                            |
      | an editor     | POST   | /api/requirements/crwp/dry-run                           | {"language":"en","rules":[{"key":"letters","label":"Letters","assetType":"grapheme","filter":{},"minCount":1}]}                 |
      | an editor     | POST   | /api/requirements/crwp/import                            | {"formatVersion":1,"note":"File","rules":[{"key":"letters","label":"Letters","assetType":"grapheme","filter":{},"minCount":1}]} |
      | an editor     | POST   | /api/requirements/crwp/cores/the-cat                     | {"note":"Reader","rules":[{"key":"letters","label":"Letters","assetType":"grapheme","filter":{},"minCount":1}]}                 |
      | an editor     | POST   | /api/requirements/crwp/cores/the-cat/versions/1/activate | none                                                                                                                            |
      | an editor     | POST   | /api/requirements/crwp/cores/the-cat/dry-run             | {"language":"en","rules":[{"key":"letters","label":"Letters","assetType":"grapheme","filter":{},"minCount":1}]}                 |
      | an editor     | POST   | /api/requirements/crwp/cores/the-cat/import              | {"formatVersion":1,"note":"File","rules":[{"key":"letters","label":"Letters","assetType":"grapheme","filter":{},"minCount":1}]} |
      | a contributor | POST   | /api/requirements/crwp                                   | {"note":"Reader","rules":[{"key":"letters","label":"Letters","assetType":"grapheme","filter":{},"minCount":1}]}                 |
      | a contributor | POST   | /api/requirements/crwp/versions/1/activate               | none                                                                                                                            |
      | a contributor | POST   | /api/requirements/crwp/dry-run                           | {"language":"en","rules":[{"key":"letters","label":"Letters","assetType":"grapheme","filter":{},"minCount":1}]}                 |
      | a contributor | POST   | /api/requirements/crwp/import                            | {"formatVersion":1,"note":"File","rules":[{"key":"letters","label":"Letters","assetType":"grapheme","filter":{},"minCount":1}]} |
      | a contributor | POST   | /api/requirements/crwp/cores/the-cat                     | {"note":"Reader","rules":[{"key":"letters","label":"Letters","assetType":"grapheme","filter":{},"minCount":1}]}                 |
      | a contributor | POST   | /api/requirements/crwp/cores/the-cat/versions/1/activate | none                                                                                                                            |
      | a contributor | POST   | /api/requirements/crwp/cores/the-cat/dry-run             | {"language":"en","rules":[{"key":"letters","label":"Letters","assetType":"grapheme","filter":{},"minCount":1}]}                 |
      | a contributor | POST   | /api/requirements/crwp/cores/the-cat/import              | {"formatVersion":1,"note":"File","rules":[{"key":"letters","label":"Letters","assetType":"grapheme","filter":{},"minCount":1}]} |

  Scenario Outline: Nobody signed in can read or write
    Given I am not signed in
    When I send <method> "/api/requirements/crwp<route>" with the body none
    Then the response status should be 401

    Examples:
      | method | route                              |
      | GET    |                                    |
      | POST   |                                    |
      | GET    | /versions                          |
      | GET    | /versions/1                        |
      | POST   | /versions/1/activate               |
      | GET    | /log                               |
      | GET    | /check?language=en                 |
      | POST   | /dry-run                           |
      | POST   | /import                            |
      | GET    | /cores/the-cat                     |
      | POST   | /cores/the-cat                     |
      | GET    | /cores/the-cat/versions            |
      | GET    | /cores/the-cat/versions/1          |
      | POST   | /cores/the-cat/versions/1/activate |
      | GET    | /cores/the-cat/log                 |
      | GET    | /cores/the-cat/check?language=en   |
      | POST   | /cores/the-cat/dry-run             |
      | POST   | /cores/the-cat/import              |

  Scenario Outline: An admin's first save is version 1 and in force at once
    Given I am signed in as an admin
    When I send POST "<base>" with the body {"note":"First list","rules":[{"key":"letters","label":"Letters","assetType":"grapheme","filter":{},"minCount":1}]}
    Then the response status should be 201
    And the response field "revision" should equal 1
    And the response field "active" should equal true
    And the response field "source" should equal "admin"
    And the response field "savedBy" should equal "admin@curiouslearning.org"
    Given I am signed in as a contributor
    When I GET "<base>"
    Then the response status should be 200
    And the response field "revision" should equal 1
    And the response field "note" should equal "First list"
    When I GET "<base>/versions/1"
    Then the response status should be 200
    And the response field "active" should equal true
    And the response field "rules" should be a list whose "key" values are "letters"

    Examples:
      | base                                 |
      | /api/requirements/crwp               |
      | /api/requirements/crwp/cores/the-cat |

  Scenario Outline: A later save waits until an admin activates it, and activating it again logs nothing
    Given I am signed in as an admin
    And I send POST "<base>" with the body {"note":"First","rules":[{"key":"letters","label":"Letters","assetType":"grapheme","filter":{},"minCount":1}]}
    When I send POST "<base>" with the body {"note":"Second","rules":[{"key":"letters","label":"Letters","assetType":"grapheme","filter":{},"minCount":2}]}
    Then the response status should be 201
    And the response field "revision" should equal 2
    And the response field "active" should equal false
    When I GET "<base>"
    Then the response field "revision" should equal 1
    When I send POST "<base>/versions/2/activate" with the body none
    Then the response status should be 200
    And the response field "revision" should equal 2
    And the response field "active" should equal true
    When I GET "<base>"
    Then the response field "revision" should equal 2
    When I GET "<base>/check?language=en"
    Then the response field "<list>.revision" should equal 2
    When I GET "<base>/log"
    Then the response field "entries" should be a list of 4 items
    When I send POST "<base>/versions/2/activate" with the body none
    Then the response status should be 200
    When I GET "<base>/log"
    Then the response field "entries" should be a list of 4 items

    Examples:
      | base                                 | list       |
      | /api/requirements/crwp               | engineList |
      | /api/requirements/crwp/cores/the-cat | coreList   |

  Scenario Outline: The versions come newest first with their rule counts, and one version by its number
    Given I am signed in as an admin
    And I send POST "<base>" with the body {"note":"One rule","rules":[{"key":"letters","label":"Letters","assetType":"grapheme","filter":{},"minCount":1}]}
    And I send POST "<base>" with the body {"note":"Two rules","rules":[{"key":"letters","label":"Letters","assetType":"grapheme","filter":{},"minCount":1},{"key":"words","label":"Words","assetType":"word","filter":{},"minCount":0}]}
    When I GET "<base>/versions"
    Then the response status should be 200
    And the response field "versions" should be a list whose "revision" values are "2, 1"
    And the response field "versions" should be a list whose "ruleCount" values are "2, 1"
    When I GET "<base>/versions/1"
    Then the response field "note" should equal "One rule"
    And the response field "active" should equal true

    Examples:
      | base                                 |
      | /api/requirements/crwp               |
      | /api/requirements/crwp/cores/the-cat |

  Scenario Outline: A save started from an older version is refused
    Given I am signed in as an admin
    And I send POST "<base>" with the body {"note":"First","rules":[{"key":"letters","label":"Letters","assetType":"grapheme","filter":{},"minCount":1}]}
    And I send POST "<base>" with the body {"note":"Second","rules":[{"key":"letters","label":"Letters","assetType":"grapheme","filter":{},"minCount":2}]}
    When I send POST "<base>" with the body {"note":"Stale","baseRevision":1,"rules":[{"key":"letters","label":"Letters","assetType":"grapheme","filter":{},"minCount":3}]}
    Then the response status should be 409
    And the error code should be "REQUIREMENTS_REVISION_CONFLICT"
    And the response field "error.details.latestRevision" should equal 2

    Examples:
      | base                                 |
      | /api/requirements/crwp               |
      | /api/requirements/crwp/cores/the-cat |

  Scenario Outline: A list with a repeated key, or a game's list with no rule, is refused and nothing is stored
    Given I am signed in as an admin
    When I send POST "<base>" with the body <body>
    Then the response status should be 400
    When I GET "<base>/versions"
    Then the response field "versions" should be a list of 0 items

    Examples:
      | base                                 | body                                                                                                                                                                                       |
      | /api/requirements/crwp               | {"note":"Twice","rules":[{"key":"letters","label":"Letters","assetType":"grapheme","filter":{},"minCount":1},{"key":"letters","label":"More","assetType":"grapheme","filter":{},"minCount":2}]} |
      | /api/requirements/crwp/cores/the-cat | {"note":"Twice","rules":[{"key":"letters","label":"Letters","assetType":"grapheme","filter":{},"minCount":1},{"key":"letters","label":"More","assetType":"grapheme","filter":{},"minCount":2}]} |
      | /api/requirements/crwp               | {"note":"Empty","rules":[]}                                                                                                                                                                |

  Scenario Outline: A dry run answers a check and stores nothing
    Given I am signed in as an admin
    When I send POST "<base>/dry-run" with the body {"language":"en","rules":[{"key":"letters","label":"Letters","assetType":"grapheme","filter":{},"minCount":1}]}
    Then the response status should be 200
    And the response field "<list>.source" should equal "dry-run"
    And the response field "rules" should be a list whose "key" values are "letters"
    When I GET "<base>/versions"
    Then the response field "versions" should be a list of 0 items

    Examples:
      | base                                 | list       |
      | /api/requirements/crwp               | engineList |
      | /api/requirements/crwp/cores/the-cat | coreList   |

  Scenario Outline: An imported file is saved, and the same rules again create nothing
    Given I am signed in as an admin
    When I send POST "<base>/import" with the body {"formatVersion":1,"note":"From a file","rules":[{"key":"letters","label":"Letters","assetType":"grapheme","filter":{},"minCount":1}]}
    Then the response status should be 201
    And the response field "created" should equal true
    And the response field "revision" should equal 1
    And the response field "source" should equal "import"
    And the response field "active" should equal true
    When I send POST "<base>/import" with the body {"formatVersion":1,"note":"Same rules, another note","rules":[{"key":"letters","label":"Letters","assetType":"grapheme","filter":{},"minCount":1}]}
    Then the response status should be 200
    And the response field "created" should equal false
    And the response field "revision" should equal 1
    When I GET "<base>/versions"
    Then the response field "versions" should be a list of 1 item

    Examples:
      | base                                 |
      | /api/requirements/crwp               |
      | /api/requirements/crwp/cores/the-cat |

  Scenario Outline: Every route names an unknown game or book
    Given I am signed in as an admin
    When I send <method> "<path>" with the body <body>
    Then the response status should be 404
    And the error code should be "NOT_FOUND"
    And the error message should mention "<message>"

    Examples:
      | method | path                                                 | body                                                                                                                            | message                               |
      | GET    | /api/requirements/nope                               | none                                                                                                                            | Unknown engine "nope"                 |
      | POST   | /api/requirements/nope                               | {"note":"Reader","rules":[{"key":"letters","label":"Letters","assetType":"grapheme","filter":{},"minCount":1}]}                 | Unknown engine "nope"                 |
      | GET    | /api/requirements/nope/versions                      | none                                                                                                                            | Unknown engine "nope"                 |
      | GET    | /api/requirements/nope/versions/1                    | none                                                                                                                            | Unknown engine "nope"                 |
      | POST   | /api/requirements/nope/versions/1/activate           | none                                                                                                                            | Unknown engine "nope"                 |
      | GET    | /api/requirements/nope/log                           | none                                                                                                                            | Unknown engine "nope"                 |
      | GET    | /api/requirements/nope/check?language=en             | none                                                                                                                            | Unknown engine "nope"                 |
      | POST   | /api/requirements/nope/dry-run                       | {"language":"en","rules":[{"key":"letters","label":"Letters","assetType":"grapheme","filter":{},"minCount":1}]}                 | Unknown engine "nope"                 |
      | POST   | /api/requirements/nope/import                        | {"formatVersion":1,"note":"File","rules":[{"key":"letters","label":"Letters","assetType":"grapheme","filter":{},"minCount":1}]} | Unknown engine "nope"                 |
      | GET    | /api/requirements/crwp/cores/nope                    | none                                                                                                                            | Unknown book "nope" for engine "crwp" |
      | POST   | /api/requirements/crwp/cores/nope                    | {"note":"Reader","rules":[{"key":"letters","label":"Letters","assetType":"grapheme","filter":{},"minCount":1}]}                 | Unknown book "nope" for engine "crwp" |
      | GET    | /api/requirements/crwp/cores/nope/versions           | none                                                                                                                            | Unknown book "nope" for engine "crwp" |
      | GET    | /api/requirements/crwp/cores/nope/versions/1         | none                                                                                                                            | Unknown book "nope" for engine "crwp" |
      | POST   | /api/requirements/crwp/cores/nope/versions/1/activate| none                                                                                                                            | Unknown book "nope" for engine "crwp" |
      | GET    | /api/requirements/crwp/cores/nope/log                | none                                                                                                                            | Unknown book "nope" for engine "crwp" |
      | GET    | /api/requirements/crwp/cores/nope/check?language=en  | none                                                                                                                            | Unknown book "nope" for engine "crwp" |
      | POST   | /api/requirements/crwp/cores/nope/dry-run            | {"language":"en","rules":[{"key":"letters","label":"Letters","assetType":"grapheme","filter":{},"minCount":1}]}                 | Unknown book "nope" for engine "crwp" |
      | POST   | /api/requirements/crwp/cores/nope/import             | {"formatVersion":1,"note":"File","rules":[{"key":"letters","label":"Letters","assetType":"grapheme","filter":{},"minCount":1}]} | Unknown book "nope" for engine "crwp" |
      | GET    | /api/requirements/nope/cores/the-cat                 | none                                                                                                                            | Unknown engine "nope"                 |
      | GET    | /api/requirements/nope/cores/the-cat/versions/1      | none                                                                                                                            | Unknown engine "nope"                 |
      | POST   | /api/requirements/nope/cores/the-cat/versions/1/activate | none                                                                                                                        | Unknown engine "nope"                 |

  Scenario Outline: A known game or book without that list or version keeps its own answer
    Given I am signed in as an admin
    When I send <method> "<path>" with the body none
    Then the response status should be 404
    And the error message should mention "<message>"

    Examples:
      | method | path                                                  | message                                            |
      | GET    | /api/requirements/crwp                                | No requirements for engine "crwp"                  |
      | GET    | /api/requirements/crwp/versions/7                     | No version 7 for engine "crwp"                     |
      | POST   | /api/requirements/crwp/versions/7/activate            | No version 7 for engine "crwp"                     |
      | GET    | /api/requirements/crwp/cores/the-cat                  | No requirements for book "the-cat" of engine "crwp" |
      | GET    | /api/requirements/crwp/cores/the-cat/versions/7       | No version 7 for book "the-cat" of engine "crwp"   |
      | POST   | /api/requirements/crwp/cores/the-cat/versions/7/activate | No version 7 for book "the-cat" of engine "crwp" |

  Scenario Outline: A revision that isn't a whole number from 1 is refused
    Given I am signed in as an admin
    When I send <method> "/api/requirements/crwp<scope>/versions/<revision><action>" with the body none
    Then the response status should be 400

    Examples:
      | method | scope          | revision | action    |
      | GET    |                | 0        |           |
      | GET    |                | x        |           |
      | POST   |                | 0        | /activate |
      | POST   |                | x        | /activate |
      | GET    | /cores/the-cat | 0        |           |
      | GET    | /cores/the-cat | x        |           |
      | POST   | /cores/the-cat | 0        | /activate |
      | POST   | /cores/the-cat | x        | /activate |
