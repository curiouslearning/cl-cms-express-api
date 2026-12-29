Feature: Groups through HTTP (Git Issue #65)
  /api/groups: who gets which manifest. Anyone on the staff reads, a signed-in editor changes. Nothing published reads
  the groups: a phone gets the same files with them and without them.

  Background:
    Given I am signed in as an editor
    When I POST "/api/game-manifests" with:
      """
      { "purpose": "pilot", "langCode": "es", "name": "Spanish pilot" }
      """
    Then the response status should be 201
    And I remember the response field "id" as "pilot"
    When I POST "/api/groups" with:
      """
      { "code": "pilot-north", "name": " Pilot schools, north " }
      """
    Then the response status should be 201
    And the response header "Location" should match "^/api/groups/[0-9a-f-]{36}$"
    And I remember the response field "id" as "group"

  Scenario: An editor makes a group, gives it a manifest and takes it away
    Then the response should match:
      """
      { "code": "pilot-north", "name": "Pilot schools, north", "description": "", "status": "open", "version": 1, "manifests": [],
        "createdBy": "editor@curiouslearning.org", "updatedBy": "editor@curiouslearning.org" }
      """
    When I send PUT "/api/groups/{{group}}/manifests/{{pilot}}" with the body { "expectedVersion": 1 }
    Then the response status should be 200
    And the response field "version" should equal 2
    And the response field "manifests" should be a list of 1 item
    And the response field "manifests.0" should match:
      """
      { "langCode": "es", "name": "Spanish pilot", "purpose": "pilot", "state": "development", "version": 1, "givenBy": "editor@curiouslearning.org" }
      """
    When I PATCH "/api/groups/{{group}}" with:
      """
      { "description": "Ten schools", "expectedVersion": 2 }
      """
    Then the response status should be 200
    And the response field "description" should equal "Ten schools"
    When I DELETE "/api/groups/{{group}}/manifests/{{pilot}}?expectedVersion=3"
    Then the response status should be 200
    And the response field "manifests" should equal []
    And the response field "version" should equal 4

  Scenario: A contributor and a token read the groups, all or those that list a manifest
    Given I send PUT "/api/groups/{{group}}/manifests/{{pilot}}" with the body {}
    And I am signed in as a contributor
    When I GET "/api/groups"
    Then the response status should be 200
    And the response field "items" should be a list whose "code" values are "pilot-north"
    When I GET "/api/groups?manifestId={{pilot}}"
    Then the response field "items" should be a list whose "code" values are "pilot-north"
    When I GET "/api/groups?manifestId={{group}}"
    Then the response field "items" should be a list whose "code" values are ""
    Given I use a bearer "upload" token owned by "contributor@curiouslearning.org"
    When I GET "/api/groups/{{group}}"
    Then the response status should be 200
    And the response field "manifests.0.langCode" should equal "es"

  Scenario Outline: A contributor changes nothing, and neither does an admin's token (<method> <path>)
    Given I am signed in as a contributor
    When I send <method> "/api/groups<path>" with the body <body>
    Then the response status should be 403
    And the error code should be "FORBIDDEN"
    Given I use a bearer "edit" token owned by "admin@curiouslearning.org"
    When I send <method> "/api/groups<path>" with the body <body>
    Then the response status should be 403
    And the error code should be "FORBIDDEN"

    Examples:
      | method | path                             | body                               |
      | POST   |                                  | { "code": "other", "name": "Other" } |
      | PATCH  | /{{group}}                       | { "name": "Other" }                |
      | PUT    | /{{group}}/manifests/{{pilot}}   | {}                                 |
      | DELETE | /{{group}}/manifests/{{pilot}}   | {}                                 |

  Scenario: An outside reviewer sees no group
    Given a reviewer "asset-reviewer" of "es" is signed in
    When I GET "/api/groups"
    Then the response status should be 403
    When I GET "/api/groups/{{group}}"
    Then the response status should be 403

  Scenario Outline: Invalid input is refused (<method> <path> <body>)
    When I send <method> "/api/groups<path>" with the body <body>
    Then the response status should be 400
    And the error code should be "VALIDATION_ERROR"

    Examples:
      | method | path                               | body                                                 |
      | POST   |                                    | { "code": "Pilot North", "name": "North" }           |
      | POST   |                                    | { "code": "north", "name": " " }                     |
      | POST   |                                    | { "code": "north", "name": "North", "members": [] }  |
      | PATCH  | /{{group}}                         | { "code": "north" }                                  |
      | PATCH  | /not-an-id                         | { "name": "North" }                                  |
      | PUT    | /{{group}}/manifests/not-an-id     | {}                                                   |
      | PUT    | /{{group}}/manifests/{{pilot}}     | { "expectedVersion": 0 }                             |

  Scenario Outline: Malformed ids and filters of a read are refused
    When I GET "/api/groups<rest>"
    Then the response status should be 400
    And the error code should be "VALIDATION_ERROR"

    Examples:
      | rest                  |
      | /not-an-id            |
      | ?manifestId=not-an-id |
      | ?member=ana           |
      | ?status=old           |

  Scenario: The refusals of the rules reach the client with their codes
    When I POST "/api/groups" with:
      """
      { "code": "pilot-north", "name": "Again" }
      """
    Then the response status should be 409
    And the error code should be "GROUP_CODE_TAKEN"
    When I send PATCH "/api/groups/{{group}}" with the body { "name": "Again", "expectedVersion": 7 }
    Then the response status should be 409
    And the error code should be "GROUP_CHANGED"
    And the response field "error.details.version" should equal 1
    When I GET "/api/game-manifests/language/es"
    Then I remember the response field "id" as "normal"
    When I send PUT "/api/groups/{{group}}/manifests/{{normal}}" with the body {}
    Then the response status should be 422
    And the error code should be "LANGUAGE_PURPOSE"
    When I send PUT "/api/groups/{{group}}/manifests/{{group}}" with the body {}
    Then the response status should be 404
    When I DELETE "/api/groups/{{group}}/manifests/{{pilot}}"
    Then the response status should be 404

  Scenario: A group is closed, found among the closed ones, and changed again once it is reopened
    When I PATCH "/api/groups/{{group}}" with:
      """
      { "status": "closed" }
      """
    Then the response status should be 200
    And the response field "status" should equal "closed"
    When I GET "/api/groups?status=closed"
    Then the response field "items" should be a list whose "code" values are "pilot-north"
    When I GET "/api/groups?status=open"
    Then the response field "items" should be a list whose "code" values are ""
    When I send PUT "/api/groups/{{group}}/manifests/{{pilot}}" with the body {}
    Then the response status should be 409
    And the error code should be "GROUP_CLOSED"
    When I send PATCH "/api/groups/{{group}}" with the body { "status": "open" }
    Then the response status should be 200
    And the response field "status" should equal "open"

  Scenario: A manifest a closed group lists cannot be deleted until the group is reopened and it is taken away
    Given I send PUT "/api/groups/{{group}}/manifests/{{pilot}}" with the body {}
    And I send PATCH "/api/groups/{{group}}" with the body { "status": "closed" }
    When I DELETE "/api/game-manifests/{{pilot}}"
    Then the response status should be 409
    And the error code should be "MANIFEST_IN_GROUPS"
    And the response field "error.details.groups" should be a list whose "code" values are "pilot-north"
    And the response field "error.details.groups.0.id" should be the remembered "group"
    And the response field "error.details.groups.0.name" should equal "Pilot schools, north"
    Given I send PATCH "/api/groups/{{group}}" with the body { "status": "open" }
    And I DELETE "/api/groups/{{group}}/manifests/{{pilot}}"
    When I DELETE "/api/game-manifests/{{pilot}}"
    Then the response status should be 204

  Scenario: Deleting a language takes its manifests out of the groups
    Given I send PUT "/api/groups/{{group}}/manifests/{{pilot}}" with the body {}
    And I POST "/api/languages" with:
      """
      { "code": "pt", "displayName": "Portuguese" }
      """
    And I POST "/api/game-manifests" with:
      """
      { "purpose": "pilot", "langCode": "pt", "name": "Portuguese pilot" }
      """
    And I remember the response field "id" as "portuguese"
    And I send PUT "/api/groups/{{group}}/manifests/{{portuguese}}" with the body {}
    And the response status should be 200
    When I DELETE "/api/languages/pt"
    Then the response status should be 204
    When I GET "/api/groups?manifestId={{portuguese}}"
    Then the response field "items" should be a list whose "id" values are ""
    When I GET "/api/groups/{{group}}"
    Then the response field "manifests" should be a list whose "langCode" values are "es"
    And the response field "version" should equal 3

  Scenario: Groups change nothing that is published: no change to publish, and the next Publish writes the same files (SC-003)
    Given the language "en" can be published with the app "crwp:the-cat"
    And I POST "/api/game-manifests" with:
      """
      { "purpose": "pilot", "langCode": "en", "name": "English pilot" }
      """
    And I remember the response field "id" as "english"
    And I POST "/api/game-manifests/{{english}}/entries" with:
      """
      { "appKey": "crwp:the-cat" }
      """
    And the response status should be 201
    And I POST "/api/revisions"
    And the response status should be 201
    And I remember the published files
    When I send PUT "/api/groups/{{group}}/manifests/{{english}}" with the body {}
    Then the response status should be 200
    When I POST "/api/game-manifests/{{english}}/promotion" with:
      """
      {}
      """
    Then the response status should be 200
    And the response field "state" should equal "qa"
    When I GET "/api/revisions/preview"
    Then the response status should be 200
    And the response field "changes" should equal []
    When I POST "/api/revisions"
    Then the response status should be 201
    When I GET "/api/revisions/2"
    Then the response field "files" should be a list whose "path" values are "static/v2/languages/en.json, static/v2/index.json"
    And the published files should be the remembered ones, apart from the revision and the time
