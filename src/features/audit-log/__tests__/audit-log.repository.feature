Feature: The audit log repository contract (Git Issue #63, change entries #118)
  The mock and Postgres store audit entries the same way: append-only, newest first, ties in reverse insertion order.

  Background:
    Given an empty audit log repository

  Scenario: An appended entry reads back as it was stored
    When the entry "e1" is appended: a "rollback" that "failed" at "2026-12-19T10:00:00.000Z"
    Then the page of 50 from 0 should be "e1" of 1
    And the entry "e1" should read back whole

  Scenario: Entries come newest first; entries at the same time, the later-stored first
    When the entry "e1" is appended: a "publish" that "succeeded" at "2026-12-19T10:00:00.000Z"
    And the entry "e2" is appended: a "publish" that "succeeded" at "2026-12-19T12:00:00.000Z"
    And the entry "e3" is appended: a "rollback" that "succeeded" at "2026-12-19T10:00:00.000Z"
    Then the page of 50 from 0 should be "e2, e3, e1" of 3
    And the page of 2 from 1 should be "e3, e1" of 3

  Scenario: A filter by kind and a time range (from inclusive, to exclusive)
    When the entry "e1" is appended: a "publish" that "succeeded" at "2026-12-18T23:59:59.999Z"
    And the entry "e2" is appended: a "publish" that "failed" at "2026-12-19T00:00:00.000Z"
    And the entry "e3" is appended: a "rollback" that "succeeded" at "2026-12-19T12:00:00.000Z"
    And the entry "e4" is appended: a "publish" that "succeeded" at "2026-12-20T00:00:00.000Z"
    Then the "publish" page of 50 from 0 should be "e4, e2, e1" of 3
    And the page from "2026-12-19T00:00:00.000Z" to "2026-12-20T00:00:00.000Z" should be "e3, e2" of 2
    And the "publish" page from "2026-12-19T00:00:00.000Z" to "2026-12-20T00:00:00.000Z" should be "e2" of 1

  Scenario: Appending an id already stored keeps the first entry
    When the entry "e1" is appended: a "publish" that "succeeded" at "2026-12-19T10:00:00.000Z"
    And the entry "e1" is appended: a "rollback" that "failed" at "2026-12-19T11:00:00.000Z"
    Then the page of 50 from 0 should be "e1" of 1
    And the entry "e1" should be a "publish" that "succeeded"

  Scenario: A change entry reads back with what it changed (#118)
    When the change "c1" is appended: "PATCH /api/words/{id}" via "session" touching "w1" at "2026-12-19T10:00:00.000Z"
    Then the "change" page of 50 from 0 should be "c1" of 1
    And the entry "c1" should read back whole
    When the change "c3" is appended: "DELETE /api/words/{id}" via "bearer" touching "w2" at "2026-12-19T12:00:00.000Z"
    Then the entry "c3" should read back whole

  Scenario: A change of a person's access reads back with the role and languages before and after (#178)
    When the change "c1" is appended with the access { "before": null, "after": { "role": "asset-reviewer", "reviewLanguages": ["fr"] } }
    And the change "c2" is appended with the access { "before": { "role": "asset-reviewer", "reviewLanguages": ["fr"] }, "after": { "role": "user", "reviewLanguages": [] } }
    And the change "c3" is appended with the access { "before": { "role": "game-reviewer", "reviewLanguages": ["es"] }, "after": null }
    Then the entry "c1" should read back whole
    And the entry "c2" should read back whole
    And the entry "c3" should read back whole

  Scenario: A filter by record finds the entries whose records include it (#118)
    When the change "c1" is appended: "PATCH /api/words/{id}" via "session" touching "w1" at "2026-12-19T10:00:00.000Z"
    And the change "c2" is appended: "library_upsert_assets" via "mcp" touching "w2, w1" at "2026-12-19T11:00:00.000Z"
    And the change "c3" is appended: "DELETE /api/words/{id}" via "bearer" touching "w2" at "2026-12-19T12:00:00.000Z"
    And the entry "e1" is appended: a "publish" that "succeeded" at "2026-12-19T13:00:00.000Z"
    Then the page for the record "w1" should be "c2, c1" of 2
    And the page for the record "w2" should be "c3, c2" of 2
    And the page for the record "w" should be "" of 0

  Scenario: A filter by person finds that person's entries, whatever their kind, and combines with the others (#171)
    When the entry "e1" is appended: a "publish" that "succeeded" at "2026-12-19T10:00:00.000Z"
    And the person "u-2" adds the entry "e2": a "publish" that "succeeded" at "2026-12-19T11:00:00.000Z"
    And the person "u-2" adds the entry "e3": a "rollback" that "failed" at "2026-12-19T12:00:00.000Z"
    Then the page for the person "u-2" should be "e3, e2" of 2
    And the "publish" page for the person "u-2" should be "e2" of 1
    And the page for the person "u-3" should be "" of 0

  Scenario: A filter by kind of record finds the changes to it through REST and MCP, and its own kinds of entry (#171)
    When the change "c1" is appended: "PATCH /api/words/{id}" via "session" touching "w1" at "2026-12-19T10:00:00.000Z"
    And the change "c2" is appended: "library_upsert_assets" via "mcp" touching "w2, w1" at "2026-12-19T11:00:00.000Z"
    And the change "c3" is appended: "PUT /api/languages/{code}/apps/order" via "bearer" touching "en" at "2026-12-19T12:00:00.000Z"
    And the change "c4" is appended: "PATCH /api/game-manifests/{id}" via "session" touching "m1" at "2026-12-19T13:00:00.000Z"
    And the change "c5" is appended: "PATCH /api/gone/{id}" via "session" touching "g1" at "2026-12-19T14:00:00.000Z"
    And the entry "e1" is appended: a "promote" that "succeeded" at "2026-12-19T15:00:00.000Z"
    And the entry "e2" is appended: a "rollback" that "succeeded" at "2026-12-19T16:00:00.000Z"
    Then the page for the kind of record "library" should be "c2, c1" of 2
    And the page for the kind of record "language" should be "c3" of 1
    And the page for the kind of record "manifest" should be "e1, c4" of 2
    And the page for the kind of record "publish" should be "e2" of 1
    And the page for the kind of record "user" should be "" of 0

  Scenario: A person, a kind of record and a page of one work together, and the total counts every match (#171)
    When the person "u-2" adds the entry "e1": a "publish" that "succeeded" at "2026-12-19T10:00:00.000Z"
    And the person "u-2" adds the entry "e2": a "promote" that "succeeded" at "2026-12-19T11:00:00.000Z"
    And the person "u-2" adds the entry "e3": a "rollback" that "failed" at "2026-12-19T12:00:00.000Z"
    And the entry "e4" is appended: a "publish" that "succeeded" at "2026-12-19T13:00:00.000Z"
    Then the page of 1 from 0 for the kind of record "publish" and the person "u-2" should be "e3" of 2
    And the page of 1 from 1 for the kind of record "publish" and the person "u-2" should be "e1" of 2
