Feature: AI pre-fill lands as a draft, through the API (Git Issue #120, R-56)
  A gameplay document version written with a bearer token (REST or MCP) is a pending draft: never live, never served.
  A person signed in to the CMS with a session, with an editor role, accepts it (it is checked again and stored as
  the live version) or discards it. The rules are in `apps.drafts.service.feature`; this suite checks the HTTP
  wiring: the routes, their guards, `?draft=true` and the status codes.

  The seed's FTM app (40000000-0000-4000-8000-000000000001) has revision 1, active; its English starter
  (50000000-0000-4000-8000-000000000001) is served from its live version 70000000-0000-4000-8000-000000000001.

  Background:
    Given I use a bearer "edit" token owned by "editor@curiouslearning.org"
    When I PATCH "/api/apps/40000000-0000-4000-8000-000000000001/contents/50000000-0000-4000-8000-000000000001" with the English starter fixture titled "From AI"
    Then the response status should be 200
    And the response field "version.draftStatus" should equal "pending"
    And the response field "version.served" should equal false
    And I remember the response field "version.id" as "draft"
    Given I am not signed in

  Scenario: A token's write is a draft the game is not served, read with ?draft=true and listed on the document
    When I GET "/api/public/contents/50000000-0000-4000-8000-000000000001" without credentials
    Then the response status should be 200
    And the response field "title" should equal "Feed the Monster"
    Given I am signed in as a contributor
    When I GET "/api/apps/40000000-0000-4000-8000-000000000001/contents/50000000-0000-4000-8000-000000000001?draft=true"
    Then the response status should be 200
    And the response field "data.title" should equal "From AI"
    And the response field "version.id" should be the remembered "draft"
    When I GET "/api/apps/40000000-0000-4000-8000-000000000001/contents/50000000-0000-4000-8000-000000000001"
    Then the response field "data.title" should equal "Feed the Monster"
    And the response field "drafts" should be a list of 1 item
    And the response field "drafts.0.id" should be the remembered "draft"
    And the response field "drafts.0.source" should equal "editor"

  Scenario: An editor signed in with a session accepts the draft, and the game is served it
    Given I sign in with a session as an editor
    When I POST "/api/apps/40000000-0000-4000-8000-000000000001/contents/50000000-0000-4000-8000-000000000001/versions/{{draft}}/accept"
    Then the response status should be 200
    And the response field "version.source" should equal "accepted"
    And the response field "version.basedOnVersionId" should be the remembered "draft"
    And the response field "version.served" should equal true
    And the response field "drafts" should be a list of 0 items
    When I GET "/api/public/contents/50000000-0000-4000-8000-000000000001" without credentials
    Then the response field "title" should equal "From AI"
    When I GET "/api/apps/40000000-0000-4000-8000-000000000001/contents/50000000-0000-4000-8000-000000000001/versions/{{draft}}"
    Then the response field "draftStatus" should equal "accepted"
    And the response field "reviewedBy" should equal "editor@curiouslearning.org"

  Scenario: An editor signed in with a session discards the draft, and nothing else changes
    Given I sign in with a session as an editor
    When I POST "/api/apps/40000000-0000-4000-8000-000000000001/contents/50000000-0000-4000-8000-000000000001/versions/{{draft}}/discard"
    Then the response status should be 200
    And the response field "draftStatus" should equal "discarded"
    And the response field "reviewedBy" should equal "editor@curiouslearning.org"
    When I GET "/api/public/contents/50000000-0000-4000-8000-000000000001" without credentials
    Then the response field "title" should equal "Feed the Monster"

  Scenario Outline: A bearer token may not <action> a draft, whoever owns it
    Given I use a bearer "edit" token owned by "<owner>"
    When I POST "/api/apps/40000000-0000-4000-8000-000000000001/contents/50000000-0000-4000-8000-000000000001/versions/{{draft}}/<action>"
    Then the response status should be 403
    And the error code should be "FORBIDDEN"

    Examples:
      | action  | owner                      |
      | accept  | editor@curiouslearning.org |
      | discard | admin@curiouslearning.org  |

  Scenario: A contributor signed in with a session may not accept a draft
    Given I sign in with a session as a contributor
    When I POST "/api/apps/40000000-0000-4000-8000-000000000001/contents/50000000-0000-4000-8000-000000000001/versions/{{draft}}/accept"
    Then the response status should be 403
    And the error code should be "FORBIDDEN"

  Scenario Outline: Accepting <what> answers <status>
    Given I sign in with a session as an editor
    When I POST "/api/apps/40000000-0000-4000-8000-000000000001/contents/50000000-0000-4000-8000-000000000001/versions/<version>/accept"
    Then the response status should be <status>
    And the error code should be "<code>"

    Examples:
      | what                  | version                              | status | code       |
      | a live version        | 70000000-0000-4000-8000-000000000001 | 409    | CONFLICT   |
      | an unknown version    | 70000000-0000-4000-8000-0000000000ff | 404    | NOT_FOUND  |
      | a malformed id        | not-a-uuid                           | 400    | VALIDATION_ERROR |

  Scenario: A token may not delete a document the game is served
    Given I use a bearer "edit" token owned by "editor@curiouslearning.org"
    When I DELETE "/api/apps/40000000-0000-4000-8000-000000000001/contents/50000000-0000-4000-8000-000000000001"
    Then the response status should be 403
    And the error code should be "FORBIDDEN"

  Scenario: A token's new document is a proposed document: listed on request, read as a draft, made a content by an editor
    Given I use a bearer "edit" token owned by "editor@curiouslearning.org"
    When I POST the English starter fixture as "From AI" in "en" to "/api/apps/40000000-0000-4000-8000-000000000001/contents"
    Then the response status should be 201
    And the response field "proposed" should equal true
    And I remember the response field "id" as "story"
    And I remember the response field "version.id" as "first"
    When I GET "/api/public/contents/{{story}}" without credentials
    Then the response status should be 409
    And the error code should be "CONTENT_VERSION_MISSING"
    Given I am not signed in
    And I sign in with a session as an editor
    When I GET "/api/apps/40000000-0000-4000-8000-000000000001/contents"
    Then the response should be a list of 1 item
    When I GET "/api/apps/40000000-0000-4000-8000-000000000001/contents?proposed=true"
    Then the response should be a list of 2 items
    When I GET "/api/apps/40000000-0000-4000-8000-000000000001/contents/{{story}}"
    Then the response status should be 404
    When I GET "/api/apps/40000000-0000-4000-8000-000000000001/contents/{{story}}?draft=true"
    Then the response status should be 200
    And the response field "proposed" should equal true
    When I POST "/api/apps/40000000-0000-4000-8000-000000000001/contents/{{story}}/versions/prepare" with:
      """
      { "schemaRevision": 1 }
      """
    Then the response status should be 200
    And the response field "basedOnVersionId" should equal "{{first}}"
    When I POST "/api/apps/40000000-0000-4000-8000-000000000001/contents/{{story}}/versions/{{first}}/accept"
    Then the response status should be 200
    And the response field "proposed" should equal false
    When I GET "/api/public/contents/{{story}}" without credentials
    Then the response status should be 200
