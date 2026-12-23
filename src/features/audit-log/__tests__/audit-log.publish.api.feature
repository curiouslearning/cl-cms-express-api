Feature: Every Publish and rollback leaves one audit entry (Git Issue #63)
  The revisions service records each Publish and rollback through the audit log's port once its outcome is known:
  who, when, the revision, what went out and the outcome. A failure to write the entry never changes the answer; the
  entry then goes to the error log whole. The publish clock reads 2026-11-20 09:30 UTC.

  Scenario: A publish that works is recorded as succeeded, with its languages and their manifests
    Given the language "es" can be published with the app "ftm"
    And I am signed in as an editor
    When I POST "/api/revisions"
    Then the response status should be 201
    Given I am signed in as an admin
    When I GET "/api/audit-log"
    Then the response field "total" should equal 1
    And the response field "items.0" should match:
      """
      { "kind": "publish", "outcome": "succeeded", "at": "2026-11-20T09:30:00.000Z",
        "actor": { "userId": "b1000000-0000-4000-8000-000000000002", "email": "editor@curiouslearning.org" },
        "revision": 1, "rollbackOf": null, "languages": ["es"], "reason": null }
      """
    And the response field "items.0.manifests" should be a list of 1 item
    And the response field "items.0.manifests.0.langCode" should equal "es"
    And the response field "items.0.manifests.0.version" should equal 1

  Scenario: A publish refused for a missing pack file is recorded as failed, with its revision and the reason
    Given the language "es" can be published with the app "ftm"
    And the pack manifest of the "es" "ftm" lang pack is missing from the content store
    And I am signed in as an editor
    When I POST "/api/revisions"
    Then the response status should be 422
    Given I am signed in as an admin
    When I GET "/api/audit-log"
    Then the response field "items.0" should match:
      """
      { "kind": "publish", "outcome": "failed", "revision": 1, "languages": ["es"],
        "reason": { "code": "MISSING_FILES" } }
      """

  Scenario: A publish refused while another runs is recorded as failed, with no revision
    Given the language "es" can be published with the app "ftm"
    And a publish started by "admin@curiouslearning.org" is running
    And I am signed in as an editor
    When I POST "/api/revisions"
    Then the response status should be 409
    Given I am signed in as an admin
    When I GET "/api/audit-log"
    Then the response field "total" should equal 1
    And the response field "items.0" should match:
      """
      { "kind": "publish", "outcome": "failed", "revision": null, "rollbackOf": null, "languages": [], "manifests": [],
        "reason": { "code": "PUBLISH_RUNNING" } }
      """

  Scenario: A write failing part-way is recorded as failed with the languages it was sending
    Given the language "es" can be published with the app "ftm"
    And the language "en" can be published with the app "ftm"
    And the content store fails its 2nd write
    And I am signed in as an editor
    When I POST "/api/revisions"
    Then the response status should be 503
    Given I am signed in as an admin
    When I GET "/api/audit-log"
    Then the response field "items.0" should match:
      """
      { "kind": "publish", "outcome": "failed", "revision": 1, "languages": ["en", "es"],
        "reason": { "code": "PUBLISH_WRITE_FAILED" } }
      """

  Scenario: A rollback that works is recorded, naming the revision it put back; each action leaves one entry
    Given the language "es" can be published with the app "ftm"
    And I am signed in as an editor
    When I POST "/api/revisions"
    And I POST "/api/revisions"
    And I POST "/api/revisions/1/rollback"
    Then the response status should be 201
    Given I am signed in as an admin
    When I GET "/api/audit-log"
    Then the response field "items" should be a list whose "kind" values are "rollback, publish, publish"
    And the response field "items" should be a list whose "revision" values are "3, 2, 1"
    And the response field "items.0" should match:
      """
      { "outcome": "succeeded", "rollbackOf": 1, "languages": ["es"], "reason": null,
        "actor": { "email": "editor@curiouslearning.org" } }
      """

  Scenario: A rollback to the live revision is refused and recorded as failed
    Given the language "es" can be published with the app "ftm"
    And I am signed in as an editor
    When I POST "/api/revisions"
    And I POST "/api/revisions/1/rollback"
    Then the response status should be 409
    Given I am signed in as an admin
    When I GET "/api/audit-log"
    Then the response field "items" should be a list whose "kind" values are "rollback, publish"
    And the response field "items.0" should match:
      """
      { "outcome": "failed", "revision": null, "rollbackOf": 1, "reason": { "code": "ROLLBACK_TARGET_LIVE" } }
      """

  Scenario: A rollback to a revision that does not exist is recorded as failed
    Given I am signed in as an editor
    When I POST "/api/revisions/9/rollback"
    Then the response status should be 404
    Given I am signed in as an admin
    When I GET "/api/audit-log?kind=rollback"
    Then the response field "items.0" should match:
      """
      { "outcome": "failed", "revision": null, "rollbackOf": 9, "reason": { "code": "NOT_FOUND" } }
      """

  Scenario: The audit store failing changes nothing for the publish; the entry goes to the error log
    Given the language "es" can be published with the app "ftm"
    And the audit store refuses every write
    And I am signed in as an editor
    When I POST "/api/revisions"
    Then the response status should be 201
    And the response field "state" should equal "published"
    And an error log line "audit entry not recorded" should hold a "publish" entry that "succeeded" for revision 1
    Given I am signed in as an admin
    When I GET "/api/audit-log"
    Then the response field "total" should equal 0

  Scenario: A bearer token refused on publish and on rollback is recorded as refused, with its owner and no token (decided 2026-12-19)
    Given the language "es" can be published with the app "ftm"
    And I use a bearer "edit" token owned by "admin@curiouslearning.org"
    When I POST "/api/revisions"
    Then the response status should be 403
    When I POST "/api/revisions/7/rollback"
    Then the response status should be 403
    Given I am not signed in
    And I am signed in as an admin
    When I GET "/api/audit-log" until the response field "total" equals 2
    And I GET "/api/audit-log?kind=rollback"
    Then the response field "total" should equal 1
    And the response field "items.0" should match:
      """
      { "kind": "rollback", "outcome": "refused", "at": "2026-11-20T09:30:00.000Z",
        "actor": { "email": "admin@curiouslearning.org" },
        "revision": null, "rollbackOf": 7, "languages": [], "manifests": [],
        "reason": { "code": "TOKEN_NOT_ALLOWED", "message": "This action requires a signed-in session" } }
      """
    And the response body should not contain "crmcp_"
    When I GET "/api/audit-log?kind=publish"
    Then the response field "total" should equal 1
    And the response field "items.0" should match:
      """
      { "kind": "publish", "outcome": "refused", "revision": null, "rollbackOf": null, "languages": [], "manifests": [],
        "reason": { "code": "TOKEN_NOT_ALLOWED" } }
      """
    And the response body should not contain "crmcp_"

  Scenario: A bearer token is refused without waiting for the audit store (a hung store does not hold the 403)
    Given the audit store never answers
    And I use a bearer "edit" token owned by "admin@curiouslearning.org"
    When I POST "/api/revisions"
    Then the response status should be 403
    When I POST "/api/revisions/7/rollback"
    Then the response status should be 403

  Scenario: Requests refused by a role or by a body that is not {} are not entries
    Given the language "es" can be published with the app "ftm"
    And I am signed in as a contributor
    When I POST "/api/revisions"
    Then the response status should be 403
    Given I am signed in as an editor
    When I POST "/api/revisions" as "text/plain" with:
      """
      publish
      """
    Then the response status should be 415
    Given I am signed in as an admin
    When I GET "/api/audit-log"
    Then the response field "total" should equal 0
