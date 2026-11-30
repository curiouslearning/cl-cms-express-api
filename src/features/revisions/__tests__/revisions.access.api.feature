Feature: Who may publish and read the live revision (spec 032, CLT-209)
  POST /api/revisions is for editors in a signed-in browser session only: the session check runs before the role
  check, so a bearer token always gets the session message. GET /api/revisions/live is for anyone signed in. The seeded
  data has no publishable language, so an accepted publish answers 422 NOTHING_TO_PUBLISH here.

  Scenario: An editor's publish reaches the service (AC1)
    Given I am signed in as an editor
    When I POST "/api/revisions"
    Then the response status should be 422
    And the error code should be "NOTHING_TO_PUBLISH"
    And revision 1 should be "failed"

  Scenario: A contributor cannot publish (AC1)
    Given I am signed in as a contributor
    When I POST "/api/revisions"
    Then the response status should be 403
    And the error code should be "FORBIDDEN"
    And there should be no revision

  Scenario: The request cannot choose the bucket (AC12)
    Given I am signed in as an editor
    When I POST "/api/revisions" with:
      """
      { "bucket": "other-bucket" }
      """
    Then the response status should be 400
    And the error code should be "VALIDATION_ERROR"
    And there should be no revision
    When I POST "/api/revisions" with:
      """
      {}
      """
    Then the response status should be 422
    And the error code should be "NOTHING_TO_PUBLISH"

  Scenario Outline: A body that is not JSON is refused (FR-015)
    Given I am signed in as an editor
    When I POST "/api/revisions" as "<type>" with:
      """
      {"bucket":"other-bucket"}
      """
    Then the response status should be 415
    And the error code should be "UNSUPPORTED_MEDIA_TYPE"
    And there should be no revision

    Examples:
      | type                              |
      | text/plain                        |
      | application/x-www-form-urlencoded |

  Scenario Outline: Only a session publishes (AC15)
    Given I present the credential "<credential>"
    When I POST "/api/revisions"
    Then the response status should be <status>
    And the error code should be "<code>"
    And the error message should mention "<message>"
    And there should be no revision

    Examples:
      | credential                                      | status | code            | message                      |
      | an upload bearer token of the editor            | 403    | FORBIDDEN       | requires a signed-in session |
      | none                                            | 401    | UNAUTHENTICATED | Authentication required      |
      | an editor session and an edit token of the editor | 403  | FORBIDDEN       | requires a signed-in session |

  Scenario Outline: A bearer token gets the session message, not the role message (AC16)
    Given I use a bearer "upload" token owned by "<owner>"
    When I POST "/api/revisions"
    Then the response status should be 403
    And the error message should mention "requires a signed-in session"
    And there should be no revision

    Examples:
      | owner                           |
      | contributor@curiouslearning.org |
      | admin@curiouslearning.org       |

  Scenario: An edit token owned by an admin cannot publish (AC14)
    Given I use a bearer "edit" token owned by "admin@curiouslearning.org"
    When I POST "/api/revisions"
    Then the response status should be 403
    And the error code should be "FORBIDDEN"
    And the error message should mention "requires a signed-in session"
    And there should be no revision

  Scenario Outline: Anyone signed in can read the live revision (AC11)
    Given I present the credential "<credential>"
    When I GET "/api/revisions/live"
    Then the response status should be 200
    And the response should match:
      """
      { "live": null, "running": null }
      """

    Examples:
      | credential                           |
      | a contributor session                |
      | an upload bearer token of the editor |

  Scenario: An anonymous caller cannot read the live revision (AC11)
    Given I am not signed in
    When I GET "/api/revisions/live"
    Then the response status should be 401

  # Rollback (spec 036, CLT-220 AC13, moved from the cancelled CLT-225). Revision 1 is published first, so a refused
  # rollback would otherwise have a target: each scenario checks that no revision 2 was recorded.

  Scenario Outline: Only a session rolls back (CLT-220 AC13)
    Given the language "es" can be published with the app "ftm"
    And I am signed in as an editor
    When I POST "/api/revisions"
    Then the response status should be 201
    Given I present the credential "<credential>"
    When I POST "/api/revisions/1/rollback"
    Then the response status should be <status>
    And the error code should be "<code>"
    And the error message should mention "<message>"
    And there should be no revision 2
    And the content store file "static/v2/index.json" should have revision 1

    Examples:
      | credential                                        | status | code            | message                      |
      | an upload bearer token of the editor              | 403    | FORBIDDEN       | requires a signed-in session |
      | none                                              | 401    | UNAUTHENTICATED | Authentication required      |
      | an editor session and an edit token of the editor | 403    | FORBIDDEN       | requires a signed-in session |

  Scenario Outline: A bearer token gets the session message on rollback, not the role message (CLT-220 AC13)
    Given the language "es" can be published with the app "ftm"
    And I am signed in as an editor
    When I POST "/api/revisions"
    Then the response status should be 201
    Given I use a bearer "<scope>" token owned by "<owner>"
    When I POST "/api/revisions/1/rollback"
    Then the response status should be 403
    And the error message should mention "requires a signed-in session"
    And there should be no revision 2
    And the content store file "static/v2/index.json" should have revision 1

    Examples:
      | scope  | owner                           |
      | upload | contributor@curiouslearning.org |
      | edit   | contributor@curiouslearning.org |
      | edit   | admin@curiouslearning.org       |

  Scenario: A contributor in a session gets the role message (CLT-220 AC13)
    Given the language "es" can be published with the app "ftm"
    And I am signed in as an editor
    When I POST "/api/revisions"
    Then the response status should be 201
    Given I present the credential "a contributor session"
    When I POST "/api/revisions/1/rollback"
    Then the response status should be 403
    And the error code should be "FORBIDDEN"
    And the error message should mention "You do not have permission"
    And there should be no revision 2
    And the content store file "static/v2/index.json" should have revision 1

  Scenario: An editor in a session rolls back (CLT-220 AC8)
    Given the language "es" can be published with the app "ftm"
    And I am signed in as an editor
    When I POST "/api/revisions"
    And I POST "/api/revisions"
    And I POST "/api/revisions/1/rollback"
    Then the response status should be 201
    And revision 3 should be "published"
