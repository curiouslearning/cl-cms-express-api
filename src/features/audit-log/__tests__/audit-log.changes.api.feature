Feature: Every change through REST is an audit entry (Git Issue #118)
  A POST, PUT, PATCH or DELETE that a signed-in or session-only mount answers with a 2xx status adds one `change`
  entry before the answer: who (the signed-in person, or a bearer token's owner), how, the operation as the contract
  names it, the path, the ids it touched and the status. Nothing else adds one: reads, refused or failed requests,
  public mounts, and the operations listed as changing nothing. Probe routes stand in for the real ones; the coverage
  scenario (audit-log.coverage.feature) checks that every documented write goes through the same mounts.

  Background:
    Given the probe routes are mounted

  Scenario: A change answered 200 is recorded with who, how, what and which records
    When the editor sends PATCH "/api/probe-changes/w1"
    Then the response status should be 200
    And the audit log should hold one change:
      """
      { "kind": "change", "outcome": "succeeded",
        "actor": { "userId": "b1000000-0000-4000-8000-000000000002", "email": "editor@curiouslearning.org" },
        "revision": null, "rollbackOf": null, "languages": [], "manifests": [], "reason": null,
        "change": { "via": "session", "operation": "PATCH /api/probe-changes/{id}", "path": "/api/probe-changes/w1", "records": ["w1"], "status": 200, "tokenId": null } }
      """

  Scenario: Every path parameter is a record, and a 204 is a change too
    When the editor sends PUT "/api/probe-changes/w1/parts/p2"
    Then the response status should be 204
    And the audit log's change should have the operation "PUT /api/probe-changes/{id}/parts/{part}", the records "w1, p2" and the status 204

  Scenario: A create names the new record from its Location
    When the editor sends POST "/api/probe-changes"
    Then the response status should be 201
    And the audit log's change should have the operation "POST /api/probe-changes", the records "new-1" and the status 201

  Scenario: A change on a session-only mount is recorded
    When the admin sends DELETE "/api/probe-session/s1"
    Then the response status should be 204
    And the audit log's change should have the operation "DELETE /api/probe-session/{id}", the records "s1" and the status 204

  Scenario: A bearer token's change names its owner and says so, never the token
    When a bearer edit token of the editor sends PATCH "/api/probe-changes/w1"
    Then the response status should be 200
    And the audit log's change should be made by the editor via "bearer"
    And the audit log's change should name the token by its id
    And no audit entry should hold the token

  Scenario Outline: Nothing is recorded when nothing changed (<case>)
    When the editor sends <method> "<path>"
    Then the response status should be <status>
    And the audit log should hold no change

    Examples:
      | case                 | method | path                         | status |
      | a read               | GET    | /api/probe-changes/w1        | 200    |
      | a refused request    | POST   | /api/probe-changes/w1/refuse | 400    |
      | a failed request     | POST   | /api/probe-changes/w1/crash  | 500    |
      | a route that is none | PATCH  | /api/probe-changes/w1/none   | 404    |
      | a public mount       | POST   | /api/probe-public            | 201    |

  Scenario: Nobody signed in changes nothing and leaves no entry
    When nobody signed in sends PATCH "/api/probe-changes/w1"
    Then the response status should be 401
    And the audit log should hold no change

  Scenario: An operation listed as changing nothing is not recorded
    When the contributor sends POST "/api/manifests/validation" with the entries of one game
    Then the response status should be 200
    And the audit log should hold no change

  Scenario: A path mounted more than once records one entry per request (review of #118)
    When the editor sends PATCH "/api/probe-twice/w1"
    Then the response status should be 200
    And the audit log's change should have the operation "PATCH /api/probe-twice/{id}", the records "w1" and the status 200

  Scenario: A created record whose Location cannot be decoded is recorded without that id (review of #118)
    When the editor sends POST "/api/probe-changes/w1/bad-location"
    Then the response status should be 201
    And the audit log's change should have the operation "POST /api/probe-changes/{id}/bad-location", the records "w1" and the status 201

  Scenario: A handler that answers and then throws sends its answer once, recorded once (review of #118)
    Given the audit store takes a moment to answer
    When the editor sends PATCH "/api/probe-changes/w1/answer-then-throw"
    Then the response status should be 200
    And the response body should be { "answered": true }
    And the audit log's change should have the operation "PATCH /api/probe-changes/{id}/answer-then-throw", the records "w1" and the status 200
