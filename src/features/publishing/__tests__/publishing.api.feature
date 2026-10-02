Feature: Publishing API
  As a CMS editor
  I want to see what changed since the last publish and trigger rebuilds and publishes
  So that devices get vetted content on purpose

  Scenario: Publishing status
    Given I am signed in as a contributor
    When I GET "/api/publishing"
    Then the response status should be 200
    And the response should match:
      """
      { "lastPublishAt": "2026-09-20T17:00:00.000Z", "rebuild": null, "publish": { "kind": "publish", "state": "succeeded" } }
      """

  Scenario: What changed since the last publish
    Given I am signed in as a contributor
    When I GET "/api/publishing/changes"
    Then the response status should be 200
    And the response field "since" should equal "2026-09-20T17:00:00.000Z"
    And the response field "changes.uploaded" should be a list of 4 items
    And the response field "changes.manifests.0.name" should equal "English"
    And the response field "changes.languages.0.code" should equal "haitian-creole"

  Scenario: Promotions show up in the change report
    Given I am signed in as an editor
    When I POST "/api/content-items/c0000000-0000-4000-8000-000000000002/promotion"
    And I GET "/api/publishing/changes"
    Then the response field "changes.promoted.0.label" should equal "engine ftm v2"
    And the response field "changes.demoted.0.label" should equal "engine ftm v1"

  Scenario: Starting a publish job
    Given I am signed in as an editor
    When I POST "/api/publishing/jobs" with:
      """
      { "kind": "publish" }
      """
    Then the response status should be 202
    And the response should match:
      """
      { "kind": "publish", "requestedBy": "editor@curiouslearning.org" }
      """
    When I GET the returned location
    Then the response status should be 200
    And the response field "state" should equal "succeeded"
    When I GET "/api/publishing/changes"
    Then the response field "changes.uploaded" should be a list of 0 items

  Scenario: Starting a rebuild job
    Given I am signed in as an admin
    When I POST "/api/publishing/jobs" with:
      """
      { "kind": "rebuild" }
      """
    Then the response status should be 202
    When I GET "/api/publishing"
    Then the response field "rebuild.kind" should equal "rebuild"

  Scenario: Contributors cannot publish
    Given I am signed in as a contributor
    When I POST "/api/publishing/jobs" with:
      """
      { "kind": "publish" }
      """
    Then the response status should be 403

  Scenario: Fetching a job that does not exist
    Given I am signed in as a contributor
    When I GET "/api/publishing/jobs/d0000000-0000-4000-8000-00000000ffff"
    Then the response status should be 404
