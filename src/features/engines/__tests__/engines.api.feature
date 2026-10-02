Feature: Engines API
  As a CMS user
  I want to browse game engines and reserve permanent content slugs
  So that uploads target stable identities

  Scenario: Anonymous callers are rejected
    Given I am not signed in
    When I GET "/api/engines"
    Then the response status should be 401
    And the error code should be "UNAUTHENTICATED"

  Scenario: Callers who are not on the allowlist are rejected
    Given I am signed in as the unlisted user "stranger@example.com"
    When I GET "/api/engines"
    Then the response status should be 401

  Scenario: Listing engines
    Given I am signed in as a contributor
    When I GET "/api/engines"
    Then the response status should be 200
    And the response should be a list of 2 items
    And the response list should contain an item matching:
      """
      { "slug": "ftm", "title": "Feed The Monster", "hasCoreLevel": false, "orientation": "landscape" }
      """

  Scenario: Fetching an engine that does not exist
    Given I am signed in as an editor
    When I GET "/api/engines/nope"
    Then the response status should be 404
    And the error code should be "NOT_FOUND"

  Scenario: Listing the cores of a three-tier engine
    Given I am signed in as an editor
    When I GET "/api/engines/crwp/cores"
    Then the response status should be 200
    And the response should be a list of 2 items
    And the response list should contain an item matching:
      """
      { "engineSlug": "crwp", "slug": "the-cat", "title": "The Cat" }
      """

  Scenario: An editor changes an engine's orientation
    Given I am signed in as an editor
    When I PATCH "/api/engines/ftm" with:
      """
      { "orientation": "auto" }
      """
    Then the response status should be 200
    And the response should match:
      """
      { "slug": "ftm", "orientation": "auto" }
      """

  Scenario: Contributors cannot change engines
    Given I am signed in as a contributor
    When I PATCH "/api/engines/ftm" with:
      """
      { "orientation": "auto" }
      """
    Then the response status should be 403
    And the error code should be "FORBIDDEN"

  Scenario: Rejecting an unknown orientation
    Given I am signed in as an editor
    When I PATCH "/api/engines/ftm" with:
      """
      { "orientation": "sideways" }
      """
    Then the response status should be 400
    And the error code should be "VALIDATION_ERROR"

  Scenario: Listing reserved engine slugs
    Given I am signed in as a contributor
    When I GET "/api/engine-slugs"
    Then the response status should be 200
    And the response should be a list of 3 items
    And the response list should contain an item matching:
      """
      { "slug": "letter-trace", "initialized": false }
      """

  Scenario: Reserving a new engine slug
    Given I am signed in as a contributor
    When I POST "/api/engine-slugs" with:
      """
      { "slug": "word-builder", "confirmed": true }
      """
    Then the response status should be 201
    And the response header "Location" should be "/api/engine-slugs/word-builder"
    And the response should match:
      """
      { "slug": "word-builder", "createdBy": "contributor@curiouslearning.org", "initialized": false }
      """

  Scenario: Reserving a slug requires confirming it is permanent
    Given I am signed in as an editor
    When I POST "/api/engine-slugs" with:
      """
      { "slug": "word-builder" }
      """
    Then the response status should be 400
    And the error code should be "VALIDATION_ERROR"

  Scenario: Engine slugs can never be reused
    Given I am signed in as an editor
    When I POST "/api/engine-slugs" with:
      """
      { "slug": "ftm", "confirmed": true }
      """
    Then the response status should be 409
    And the error code should be "CONFLICT"

  Scenario: Rejecting a malformed slug
    Given I am signed in as an editor
    When I POST "/api/engine-slugs" with:
      """
      { "slug": "Bad Slug!", "confirmed": true }
      """
    Then the response status should be 400
    And the error code should be "VALIDATION_ERROR"

  Scenario: Reserving a core slug under a three-tier engine
    Given I am signed in as an editor
    When I POST "/api/engine-slugs/crwp/core-slugs" with:
      """
      { "slug": "the-dog", "confirmed": true }
      """
    Then the response status should be 201
    And the response header "Location" should be "/api/engine-slugs/crwp/core-slugs/the-dog"
    When I GET "/api/engine-slugs/crwp/core-slugs"
    Then the response should be a list of 3 items

  Scenario: Two-tier engines have no core slugs
    Given I am signed in as an editor
    When I POST "/api/engine-slugs/ftm/core-slugs" with:
      """
      { "slug": "a-book", "confirmed": true }
      """
    Then the response status should be 400
    And the error code should be "BAD_REQUEST"

  Scenario Outline: Every documented orientation is accepted and kept
    Given I am signed in as an editor
    When I send PATCH "/api/engines/crwp" with the body {"orientation": "<orientation>"}
    Then the response status should be 200
    When I GET "/api/engines/crwp"
    Then the response field "orientation" should equal "<orientation>"

    Examples:
      | orientation |
      | portrait    |
      | landscape   |
      | auto        |

  Scenario: Changing orientation of an unknown engine answers 404
    Given I am signed in as an editor
    When I send PATCH "/api/engines/nope" with the body {"orientation": "auto"}
    Then the response status should be 404
