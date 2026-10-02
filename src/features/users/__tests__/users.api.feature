Feature: Users API
  As a CMS admin
  I want to manage who may sign in and with which role
  So that only trusted people can change content

  Scenario Outline: The current user sees their own permissions
    Given I am signed in as <who>
    When I GET "/api/me"
    Then the response status should be 200
    And the response should match:
      """
      { "email": "<email>", "role": "<role>", "permissions": { "canUpload": true, "canEdit": <canEdit>, "canManageUsers": <canManageUsers> } }
      """

    Examples:
      | who           | email                           | role        | canEdit | canManageUsers |
      | an admin      | admin@curiouslearning.org       | admin       | true    | true           |
      | an editor     | editor@curiouslearning.org      | user        | true    | false          |
      | a contributor | contributor@curiouslearning.org | contributor | false   | false          |

  Scenario: Listing the allowlist
    Given I am signed in as an admin
    When I GET "/api/users"
    Then the response status should be 200
    And the response should be a list of 3 items

  Scenario: Only admins manage users
    Given I am signed in as an editor
    When I GET "/api/users"
    Then the response status should be 403
    And the error code should be "FORBIDDEN"

  Scenario: Adding a user
    Given I am signed in as an admin
    When I POST "/api/users" with:
      """
      { "email": "New.Person@Example.org", "role": "contributor", "note": "Translator" }
      """
    Then the response status should be 201
    And the response header "Location" should be "/api/users/new.person%40example.org"
    And the response should match:
      """
      { "email": "new.person@example.org", "role": "contributor", "addedBy": "admin@curiouslearning.org", "autoAddManifest": null }
      """
    When I GET the returned location
    Then the response status should be 200

  Scenario: The new user can sign in straight away
    Given I am signed in as an admin
    When I POST "/api/users" with:
      """
      { "email": "fresh@example.org" }
      """
    And I am signed in as the unlisted user "fresh@example.org"
    And I GET "/api/me"
    Then the response status should be 200
    And the response field "role" should equal "user"

  Scenario: Adding a user twice
    Given I am signed in as an admin
    When I POST "/api/users" with:
      """
      { "email": "editor@curiouslearning.org" }
      """
    Then the response status should be 409

  Scenario: Rejecting an invalid email
    Given I am signed in as an admin
    When I POST "/api/users" with:
      """
      { "email": "not-an-email" }
      """
    Then the response status should be 400
    And the error code should be "VALIDATION_ERROR"

  Scenario: Auto-add targets must be existing manifests
    Given I am signed in as an admin
    When I PATCH "/api/users/editor@curiouslearning.org" with:
      """
      { "autoAddManifest": "a0000000-0000-4000-8000-00000000ffff" }
      """
    Then the response status should be 400
    And the error code should be "BAD_REQUEST"

  Scenario: Changing a user's role
    Given I am signed in as an admin
    When I PATCH "/api/users/contributor@curiouslearning.org" with:
      """
      { "role": "user", "autoAddManifest": "a0000000-0000-4000-8000-000000000002" }
      """
    Then the response status should be 200
    And the response should match:
      """
      { "role": "user", "autoAddManifest": "a0000000-0000-4000-8000-000000000002" }
      """

  Scenario: Admins cannot demote themselves
    Given I am signed in as an admin
    When I PATCH "/api/users/admin@curiouslearning.org" with:
      """
      { "role": "user" }
      """
    Then the response status should be 400

  Scenario: Updating a user who does not exist
    Given I am signed in as an admin
    When I PATCH "/api/users/ghost@example.org" with:
      """
      { "note": "boo" }
      """
    Then the response status should be 404

  Scenario: Removing a user revokes their access
    Given I am signed in as an admin
    When I DELETE "/api/users/editor@curiouslearning.org"
    Then the response status should be 204
    When I am signed in as an editor
    And I GET "/api/me"
    Then the response status should be 401

  Scenario: Admins cannot remove themselves
    Given I am signed in as an admin
    When I DELETE "/api/users/admin@curiouslearning.org"
    Then the response status should be 400

  Scenario: Removing a user who does not exist
    Given I am signed in as an admin
    When I DELETE "/api/users/ghost@example.org"
    Then the response status should be 404
