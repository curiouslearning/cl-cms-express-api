Feature: Recording and reading the audit log (Git Issue #63)
  The record port gives each entry an id and stores it. It never throws: it tries three times, waiting 200 ms and then
  1 s between tries, and when the store still fails it writes the whole entry to the error log, so it is not lost and
  the action is not left half done.

  Scenario: A recorded entry is stored with a new id
    Given an audit log service whose next id is "e-1"
    When a succeeded publish of revision 4 by the editor is recorded
    Then the store should hold 1 entry
    And the stored entry "e-1" should be that publish
    And the waits between tries should be "none"

  Scenario: A store that fails once is tried again and keeps one entry
    Given an audit log service whose next id is "e-1"
    And the store fails 1 time
    When a succeeded publish of revision 4 by the editor is recorded
    Then the store should have been asked 2 times
    And the store should hold 1 entry
    And no error should have been logged
    And the waits between tries should be "200"

  Scenario: A store that keeps failing: three tries, then the error log holds the whole entry, and recording resolves
    Given an audit log service whose next id is "e-1"
    And the store fails 3 times
    When a succeeded publish of revision 4 by the editor is recorded
    Then recording should have resolved
    And the store should have been asked 3 times
    And the waits between tries should be "200, 1000"
    And the store should hold 0 entries
    And the error log should have "audit entry not recorded" with the entry "e-1" and the store's error

  Scenario: The list answers the public shape, newest first, with its paging
    Given an audit log service whose next id is "e-1"
    When a succeeded publish of revision 4 by the editor is recorded
    And the next id is "e-2"
    And a failed rollback of revision 1 by the editor is recorded later
    Then the list of 50 from 0 should be:
      """
      { "items": [
          { "id": "e-2", "kind": "rollback", "outcome": "failed", "at": "2026-12-19T10:05:00.000Z",
            "actor": { "userId": "b1000000-0000-4000-8000-000000000002", "email": "editor@curiouslearning.org" },
            "revision": null, "rollbackOf": 1, "languages": [], "manifests": [],
            "reason": { "code": "ROLLBACK_TARGET_LIVE", "message": "Revision 1 is already live" }, "change": null, "recordType": "publish", "people": [] },
          { "id": "e-1", "kind": "publish", "outcome": "succeeded", "at": "2026-12-19T10:00:00.000Z",
            "actor": { "userId": "b1000000-0000-4000-8000-000000000002", "email": "editor@curiouslearning.org" },
            "revision": 4, "rollbackOf": null, "languages": ["en", "es"],
            "manifests": [{ "langCode": "es", "manifestId": "m-es", "version": 7 }], "reason": null, "change": null, "recordType": "publish", "people": [] }
        ],
        "total": 2, "limit": 50, "offset": 0 }
      """
    And the "rollback" list of 50 from 0 should hold "e-2" of 1

  Scenario: A change is stored as a succeeded change entry and listed with what it changed (#118)
    Given an audit log service whose next id is "c-1"
    When the editor's change "PATCH /api/words/{id}" of "w1" through a session is recorded
    Then the list of 50 from 0 should be:
      """
      { "items": [
          { "id": "c-1", "kind": "change", "outcome": "succeeded", "at": "2026-12-22T09:00:00.000Z",
            "actor": { "userId": "b1000000-0000-4000-8000-000000000002", "email": "editor@curiouslearning.org" },
            "revision": null, "rollbackOf": null, "languages": [], "manifests": [], "reason": null,
            "change": { "via": "session", "operation": "PATCH /api/words/{id}", "path": "/api/words/w1", "records": ["w1"], "status": 200, "tokenId": null, "access": null }, "recordType": "library", "people": [] }
        ],
        "total": 1, "limit": 50, "offset": 0 }
      """
    And the waits between tries should be "none"

  Scenario: A change of a person's access is listed with what they had before and have after (#178)
    Given an audit log service whose next id is "c-1"
    When the editor's change of a person's access { "before": { "role": "user", "reviewLanguages": [] }, "after": { "role": "asset-reviewer", "reviewLanguages": ["fr"] } } is recorded
    Then the access listed for "c-1" should be { "before": { "role": "user", "reviewLanguages": [] }, "after": { "role": "asset-reviewer", "reviewLanguages": ["fr"] } }

  Scenario: A change of a person's access the store keeps refusing is in the error log line (#178)
    Given an audit log service whose next id is "c-1"
    And the store fails 3 times
    When the editor's change of a person's access { "before": null, "after": { "role": "asset-reviewer", "reviewLanguages": ["fr"] } } is recorded
    Then the entry in the error log should have the access { "before": null, "after": { "role": "asset-reviewer", "reviewLanguages": ["fr"] } }

  Scenario: A change the store keeps refusing goes whole to the error log after three tries (#118)
    Given an audit log service whose next id is "c-1"
    And the store fails 3 times
    When the editor's change "PATCH /api/words/{id}" of "w1" through a session is recorded
    Then recording should have resolved
    And the store should have been asked 3 times
    And the error log should have "audit entry not recorded" with the change "c-1"

  Scenario: A store that never answers: each try gives up after 2 seconds, then the error log holds the entry (review of #118)
    Given an audit log service whose next id is "c-1"
    And the store never answers
    When the editor's change "PATCH /api/words/{id}" of "w1" through a session is recorded
    Then recording should have resolved
    And the store should have been asked 3 times
    And each try should have been given 2000 ms
    And the waits between tries should be "200, 1000"
    And the error log should have "audit entry not recorded" for "c-1" with the error "the audit store did not answer within 2000 ms"

  Scenario: An MCP write that stored something is a change entry via mcp, naming the tool and its ids (#118)
    Given an audit log service whose next id is "c-1"
    When the editor's MCP tool "library_update_asset" touching "a1, a2" is recorded
    Then the store should hold 1 entry
    And the stored change "c-1" should be via "mcp", the operation "library_update_asset", the records "a1, a2", the token "token-1", no path and no status

  Scenario Outline: An MCP write is not recorded when it stored nothing (<case>) (#118)
    Given an audit log service whose next id is "c-1"
    When the editor's MCP tool "<tool>" touching "<ids>" is recorded
    Then the store should hold 0 entries

    Examples:
      | case                     | tool                  | ids |
      | a check-only tool        | apps_check_schema     | a1  |
      | a call that touched none | library_upsert_assets |     |
