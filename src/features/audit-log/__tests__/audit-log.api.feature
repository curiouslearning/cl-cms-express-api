Feature: Reading the audit log through the API (Git Issue #63)
  Signed-in admins (a session; a bearer token is refused) read the audit log a page at a time, newest first, narrowed by kind, time, record (#118), person and kind of record (#171). Nothing edits or deletes an
  entry: the log has no write route.

  Background:
    Given the audit log holds:
      | id | kind     | outcome   | at                       | revision | rollbackOf |
      | e1 | publish  | succeeded | 2026-12-18T09:00:00.000Z | 1        |            |
      | e2 | publish  | failed    | 2026-12-19T09:00:00.000Z | 2        |            |
      | e3 | rollback | succeeded | 2026-12-19T10:00:00.000Z | 3        | 1          |

  Scenario: An admin reads the log, newest first
    Given I am signed in as an admin
    When I GET "/api/audit-log"
    Then the response status should be 200
    And the response field "items" should be a list whose "id" values are "e3, e2, e1"
    And the response should match:
      """
      { "total": 3, "limit": 50, "offset": 0 }
      """
    And the response field "items.0" should equal { "id": "e3", "kind": "rollback", "outcome": "succeeded", "at": "2026-12-19T10:00:00.000Z", "actor": { "userId": "b1000000-0000-4000-8000-000000000002", "email": "editor@curiouslearning.org" }, "revision": 3, "rollbackOf": 1, "languages": ["es"], "manifests": [], "reason": null, "change": null, "recordType": "publish", "people": [] }

  Scenario: A page of the log
    Given I am signed in as an admin
    When I GET "/api/audit-log?limit=1&offset=1"
    Then the response field "items" should be a list whose "id" values are "e2"
    And the response should match:
      """
      { "total": 3, "limit": 1, "offset": 1 }
      """

  Scenario: Narrowed to one kind
    Given I am signed in as an admin
    When I GET "/api/audit-log?kind=publish"
    Then the response field "items" should be a list whose "id" values are "e2, e1"
    And the response field "total" should equal 2

  Scenario: Narrowed to a time range: from inclusive, to exclusive
    Given I am signed in as an admin
    When I GET "/api/audit-log?from=2026-12-19T09:00:00.000Z&to=2026-12-19T10:00:00.000Z"
    Then the response field "items" should be a list whose "id" values are "e2"
    And the response field "total" should equal 1

  Scenario Outline: A malformed query is refused (<case>)
    Given I am signed in as an admin
    When I GET "/api/audit-log?<query>"
    Then the response status should be 400
    And the error code should be "VALIDATION_ERROR"

    Examples:
      | case               | query                                                 |
      | unknown kind       | kind=delete                                           |
      | not a date-time    | from=yesterday                                        |
      | from after to      | from=2026-12-20T00:00:00.000Z&to=2026-12-19T00:00:00Z |
      | limit too large    | limit=201                                             |
      | empty record       | record=                                               |
      | negative offset    | offset=-1                                             |
      | empty actor        | actor=                                                |
      | unknown record type | recordType=word                                      |

  Scenario: Narrowed to one record: the entries whose records include it, change entries with what they changed (#118)
    Given the audit log holds:
      | id | kind   | outcome   | at                       | operation               | records |
      | c1 | change | succeeded | 2026-12-20T09:00:00.000Z | PATCH /api/words/{id}   | w1      |
      | c2 | change | succeeded | 2026-12-20T10:00:00.000Z | DELETE /api/words/{id}  | w2      |
    And I am signed in as an admin
    When I GET "/api/audit-log?record=w1"
    Then the response status should be 200
    And the response field "items" should be a list whose "id" values are "c1"
    And the response field "items.0.change" should equal { "via": "session", "operation": "PATCH /api/words/{id}", "path": "/api/words/w1", "records": ["w1"], "status": 200, "tokenId": null, "access": null }
    When I GET "/api/audit-log?kind=change"
    Then the response field "items" should be a list whose "id" values are "c2, c1"

  Scenario: Narrowed to one person by their user id (#171)
    Given I am signed in as an admin
    When I GET "/api/audit-log?actor=b1000000-0000-4000-8000-000000000002&kind=publish"
    Then the response field "items" should be a list whose "id" values are "e2, e1"
    When I GET "/api/audit-log?actor=nobody"
    Then the response status should be 200
    And the response field "total" should equal 0

  Scenario: Narrowed to one kind of record, which each entry names (#171)
    Given the audit log holds:
      | id | kind   | outcome   | at                       | operation             | records |
      | c1 | change | succeeded | 2026-12-20T09:00:00.000Z | PATCH /api/words/{id} | w1      |
    And I am signed in as an admin
    When I GET "/api/audit-log?recordType=library"
    Then the response status should be 200
    And the response field "items" should be a list whose "id" values are "c1"
    And the response field "items.0.recordType" should equal "library"

  Scenario: A write on a path mounted three times is one entry (review of #118: /api/languages)
    Given the language app overrides of the mock data are stored
    And I am signed in as an editor
    When I send PUT "/api/languages/en/apps/order" with the body { "appKeys": ["crwp:the-cat", "ftm"] }
    Then the response status should be 200
    Given I am signed in as an admin
    When I GET "/api/audit-log?kind=change"
    Then the response field "total" should equal 1
    And the response field "items.0.change.operation" should equal "PUT /api/languages/{code}/apps/order"

  Scenario: A change to a person keeps their user id, never their email (review of #118)
    Given I am signed in as an admin
    When I send POST "/api/users" with the body { "email": "new.person@curiouslearning.org", "role": "contributor" }
    Then the response status should be 201
    When I send PATCH "/api/users/new.person@curiouslearning.org" with the body { "role": "user", "expectedRole": "contributor" }
    Then the response status should be 200
    When I send DELETE "/api/users/new.person@curiouslearning.org" with the body {}
    Then the response status should be 204
    And every change entry should name "new.person@curiouslearning.org" by their user id
    When I GET "/api/audit-log?kind=change"
    Then the response field "total" should equal 3
    And the response field "items.0.change.path" should equal "/api/users/{email}"
    And the response field "items.2.change.path" should equal "/api/users"
    And the response field "items.0.people" should name "new.person@curiouslearning.org" by their user id
    And no stored audit entry should contain "new.person"

  Scenario: A change of a person's role or review languages says what they had and have, never their note (#178)
    Given I am signed in as an admin
    When I send POST "/api/users" with the body { "email": "new.person@example.org", "role": "asset-reviewer", "reviewLanguages": ["fr"], "note": "a private note" }
    Then the response status should be 201
    When I send PATCH "/api/users/new.person@example.org" with the body { "role": "user", "expectedRole": "asset-reviewer", "note": "another private note" }
    Then the response status should be 200
    When I send PATCH "/api/users/new.person@example.org" with the body { "note": "one more private note", "expectedRole": "user" }
    Then the response status should be 200
    When I send DELETE "/api/users/new.person@example.org" with the body {}
    Then the response status should be 204
    When I GET "/api/audit-log?recordType=user"
    Then the response field "total" should equal 4
    And the response field "items.0.change.access" should equal { "before": { "role": "user", "reviewLanguages": [] }, "after": null }
    And the response field "items.1.change.access" should equal null
    And the response field "items.2.change.access" should equal { "before": { "role": "asset-reviewer", "reviewLanguages": ["fr"] }, "after": { "role": "user", "reviewLanguages": [] } }
    And the response field "items.2.actor.email" should equal "admin@curiouslearning.org"
    And the response field "items.3.change.access" should equal { "before": null, "after": { "role": "asset-reviewer", "reviewLanguages": ["fr"] } }
    And the response field "items.0.people" should name "new.person@example.org" by their user id
    And the response field "items.1.people" should name "new.person@example.org" by their user id
    And the response field "items.3.people" should name "new.person@example.org" by their user id
    And the response body should not contain "private note"
    And no stored audit entry should contain "new.person"

  Scenario: A change of languages alone, and an add after a removal, read as what they are (review of #178)
    Given I am signed in as an admin
    When I send POST "/api/users" with the body { "email": "new.person@example.org", "role": "asset-reviewer", "reviewLanguages": ["fr"] }
    Then the response status should be 201
    When I send PATCH "/api/users/new.person@example.org" with the body { "reviewLanguages": ["fr", "es"], "expectedRole": "asset-reviewer" }
    Then the response status should be 200
    When I send DELETE "/api/users/new.person@example.org" with the body {}
    Then the response status should be 204
    When I send POST "/api/users" with the body { "email": "new.person@example.org", "role": "game-reviewer", "reviewLanguages": ["es"] }
    Then the response status should be 201
    And every change entry should name "new.person@example.org" by their user id
    When I GET "/api/audit-log?recordType=user"
    Then the response field "total" should equal 4
    And the response field "items.0.change.access" should equal { "before": null, "after": { "role": "game-reviewer", "reviewLanguages": ["es"] } }
    And the response field "items.1.change.access" should equal { "before": { "role": "asset-reviewer", "reviewLanguages": ["fr", "es"] }, "after": null }
    And the response field "items.2.change.access" should equal { "before": { "role": "asset-reviewer", "reviewLanguages": ["fr"] }, "after": { "role": "asset-reviewer", "reviewLanguages": ["fr", "es"] } }

  Scenario: A change to a person names them though their row cannot be read again after it (review of #178)
    Given I am signed in as an admin
    And no user can be read by email any more once "contributor@curiouslearning.org" was changed
    When I send PATCH "/api/users/contributor@curiouslearning.org" with the body { "role": "user", "expectedRole": "contributor" }
    Then the response status should be 200
    And the audit log should hold one change "PATCH /api/users/{email}" whose records include "b1000000-0000-4000-8000-000000000003"

  Scenario Outline: Only admins read the log (<role>)
    Given I am signed in as <role>
    When I GET "/api/audit-log"
    Then the response status should be 403
    And the error code should be "FORBIDDEN"

    Examples:
      | role          |
      | an editor     |
      | a contributor |

  Scenario Outline: A bearer token cannot read the log, whoever owns it (decided 2026-12-19: signed-in persons only)
    Given I use a bearer "<scope>" token owned by "admin@curiouslearning.org"
    When I GET "/api/audit-log"
    Then the response status should be 403
    And the error code should be "FORBIDDEN"
    And the error message should mention "requires a signed-in session"

    Examples:
      | scope  |
      | edit   |
      | upload |

  Scenario: Nobody signed in cannot read the log
    Given I am not signed in
    When I GET "/api/audit-log"
    Then the response status should be 401

  Scenario Outline: Nothing edits or deletes an entry (<method>)
    Given I am signed in as an admin
    When I send <method> "<path>" with the body {}
    Then the response status should be 404
    When I GET "/api/audit-log"
    Then the response field "items" should be a list whose "id" values are "e3, e2, e1"

    Examples:
      | method | path              |
      | POST   | /api/audit-log    |
      | PUT    | /api/audit-log/e1 |
      | PATCH  | /api/audit-log/e1 |
      | DELETE | /api/audit-log/e1 |
