Feature: Users API
  As a CMS admin
  I want to manage who may sign in and with which role
  So that only trusted people can change content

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
      { "email": "new.person@example.org", "role": "contributor", "addedBy": "admin@curiouslearning.org", "autoAddManifest": "a0000000-0000-4000-8000-000000000001", "status": "active", "deactivatedAt": null }
      """
    When I GET the returned location
    Then the response status should be 200
    And the response should match:
      """
      { "email": "new.person@example.org", "status": "active", "deactivatedAt": null }
      """

  Scenario: The new user can sign in straight away
    Given I am signed in as an admin
    When I POST "/api/users" with:
      """
      { "email": "fresh@example.org" }
      """
    And I am signed in as the unlisted user "fresh@example.org"
    And I GET "/api/me"
    Then the response status should be 200
    And the response field "user.role" should equal "user"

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
      { "autoAddManifest": "a0000000-0000-4000-8000-00000000ffff", "expectedRole": "user" }
      """
    Then the response status should be 400
    And the error code should be "BAD_REQUEST"

  Scenario: Changing a user's role
    Given I am signed in as an admin
    When I PATCH "/api/users/contributor@curiouslearning.org" with:
      """
      { "role": "user", "autoAddManifest": "a0000000-0000-4000-8000-000000000002", "expectedRole": "contributor" }
      """
    Then the response status should be 200
    And the response should match:
      """
      { "role": "user", "autoAddManifest": "a0000000-0000-4000-8000-000000000002", "status": "active", "deactivatedAt": null }
      """

  Scenario: A role change says which role the admin saw, and is refused once it is another (Git Issue #61)
    Given I am signed in as an admin
    When I PATCH "/api/users/contributor@curiouslearning.org" with:
      """
      { "role": "admin", "expectedRole": "user" }
      """
    Then the response status should be 409
    And the error code should be "CONFLICT"
    When I PATCH "/api/users/contributor@curiouslearning.org" with:
      """
      { "role": "user", "expectedRole": "contributor" }
      """
    Then the response status should be 200
    And the response field "role" should equal "user"
    When I PATCH "/api/users/contributor@curiouslearning.org" with:
      """
      { "note": "x", "expectedRole": "owner" }
      """
    Then the response status should be 400

  Scenario Outline: A change that does not say which role the admin saw is refused, whatever it changes (Git Issue #183)
    Given I am signed in as an admin
    When I POST "/api/users" with:
      """
      { "email": "reviewer@example.org", "role": "asset-reviewer", "reviewLanguages": ["fr"], "note": "Partner", "autoAddManifest": "a0000000-0000-4000-8000-000000000002" }
      """
    Then the response status should be 201
    When I PATCH "/api/users/reviewer@example.org" with:
      """
      <body>
      """
    Then the response status should be 400
    And the error code should be "VALIDATION_ERROR"
    And the response field "error.details.0.path.0" should equal "expectedRole"
    When I GET "/api/users/reviewer@example.org"
    Then the response status should be 200
    And the response should match:
      """
      { "role": "asset-reviewer", "reviewLanguages": ["fr"], "note": "Partner", "autoAddManifest": "a0000000-0000-4000-8000-000000000002" }
      """

    Examples:
      | body                                                                 |
      | { "role": "game-reviewer" }                                          |
      | { "note": "x" }                                                      |
      | { "reviewLanguages": ["es"], "expectedReviewLanguages": ["fr"] }     |
      | { "autoAddManifest": "a0000000-0000-4000-8000-000000000001" }        |

  Scenario: A change of languages says which ones the admin saw, and is refused once they are others (Git Issue #61)
    Given I am signed in as an admin
    When I PATCH "/api/users/contributor@curiouslearning.org" with:
      """
      { "note": "x", "expectedRole": "contributor", "expectedReviewLanguages": ["fr"] }
      """
    Then the response status should be 409
    And the error code should be "CONFLICT"
    When I PATCH "/api/users/contributor@curiouslearning.org" with:
      """
      { "note": "x", "expectedRole": "contributor", "expectedReviewLanguages": [] }
      """
    Then the response status should be 200
    And the response field "note" should equal "x"
    When I PATCH "/api/users/contributor@curiouslearning.org" with:
      """
      { "note": "x", "expectedRole": "contributor", "expectedReviewLanguages": "fr" }
      """
    Then the response status should be 400

  Scenario: Admins cannot demote themselves
    Given I am signed in as an admin
    When I PATCH "/api/users/admin@curiouslearning.org" with:
      """
      { "role": "user", "expectedRole": "admin" }
      """
    Then the response status should be 400
    And the error code should be "BAD_REQUEST"

  Scenario: Updating a user who does not exist
    Given I am signed in as an admin
    When I PATCH "/api/users/ghost@example.org" with:
      """
      { "note": "boo", "expectedRole": "user" }
      """
    Then the response status should be 404

  Scenario: Removing a user revokes their access
    Given I am signed in as an admin
    When I DELETE "/api/users/editor@curiouslearning.org"
    Then the response status should be 204
    When I am signed in as an editor
    And I GET "/api/engines"
    Then the response status should be 401
    When I GET "/api/me"
    Then the response field "authenticated" should equal false

  Scenario: Admins cannot remove themselves
    Given I am signed in as an admin
    When I DELETE "/api/users/admin@curiouslearning.org"
    Then the response status should be 400

  Scenario: Removing a user who does not exist
    Given I am signed in as an admin
    When I DELETE "/api/users/ghost@example.org"
    Then the response status should be 404

  Scenario: Removing a user removes their tokens
    Given I am signed in as an admin
    When I GET "/api/mcp-tokens?scope=all"
    Then the response list should contain an item matching:
      """
      { "ownerEmail": "editor@curiouslearning.org" }
      """
    When I DELETE "/api/users/editor@curiouslearning.org"
    Then the response status should be 204
    When I GET "/api/mcp-tokens?scope=all"
    Then the response list should not contain an item matching:
      """
      { "ownerEmail": "editor@curiouslearning.org" }
      """

  Scenario: New users auto-add to the all-development manifest by default
    Given I am signed in as an admin
    When I POST "/api/users" with:
      """
      { "email": "translator@example.org", "role": "contributor" }
      """
    Then the response status should be 201
    And the response field "autoAddManifest" should equal "a0000000-0000-4000-8000-000000000001"

  Scenario: An explicit null means no auto-add manifest
    Given I am signed in as an admin
    When I POST "/api/users" with:
      """
      { "email": "translator@example.org", "autoAddManifest": null }
      """
    Then the response status should be 201
    And the response field "autoAddManifest" should equal null

  Scenario: Empty strings are stored as null
    Given I am signed in as an admin
    When I POST "/api/users" with:
      """
      { "email": "translator@example.org", "note": "", "autoAddManifest": "" }
      """
    Then the response status should be 201
    And the response field "note" should equal null
    And the response field "autoAddManifest" should equal null
    When I PATCH "/api/users/contributor@curiouslearning.org" with:
      """
      { "autoAddManifest": "", "expectedRole": "contributor" }
      """
    Then the response field "autoAddManifest" should equal null

  Scenario: The test deployment starts with the M23 admins on the allowlist (spec 012)
    Given the server starts as the test deployment
    And I am signed in as an admin
    When I GET "/api/users"
    Then the response list should contain an item matching:
      """
      { "email": "miguelc@codev.com", "role": "admin" }
      """
    And the response list should contain an item matching:
      """
      { "email": "miguelc@curiouslearning.org", "role": "admin" }
      """

  Scenario: Other deployments start without them
    Given I am signed in as an admin
    When I GET "/api/users"
    Then the response list should not contain an item matching:
      """
      { "email": "miguelc@codev.com" }
      """

  Scenario: Every caller carries their user id, whatever the credential (CLT-185)
    Given I am signed in as an editor
    When I GET "/api/me"
    Then the response field "user.id" should equal "b1000000-0000-4000-8000-000000000002"
    Given I sign in with a session as a contributor
    When I GET "/api/me"
    Then the response field "user.id" should equal "b1000000-0000-4000-8000-000000000003"

  Scenario: A deactivated user's test identity is refused (CLT-185)
    Given "editor@curiouslearning.org" is removed from the allowlist
    And I am signed in as an editor
    When I GET "/api/engines"
    Then the response status should be 401

  Scenario: Users are listed and added with their id (CLT-185)
    Given I am signed in as an admin
    When I GET "/api/users"
    Then the response list should contain an item matching:
      """
      { "id": "b1000000-0000-4000-8000-000000000001", "email": "admin@curiouslearning.org" }
      """
    When I POST "/api/users" with:
      """
      { "email": "new@example.org" }
      """
    Then the response status should be 201
    And the response field "id" should be a new user id

  Scenario: Removing a user keeps them, readable by id, off the allowlist (CLT-185)
    Given I am signed in as an admin
    When I DELETE "/api/users/Editor@CuriousLearning.org"
    Then the response status should be 204
    And the user id "b1000000-0000-4000-8000-000000000002" should stand for "editor@curiouslearning.org", removed
    When I GET "/api/users"
    Then the response list should not contain an item matching:
      """
      { "email": "editor@curiouslearning.org" }
      """
    When I GET "/api/users/editor@curiouslearning.org"
    Then the response status should be 404
    When I PATCH "/api/users/editor@curiouslearning.org" with:
      """
      { "note": "back?", "expectedRole": "user" }
      """
    Then the response status should be 404
    When I DELETE "/api/users/editor@curiouslearning.org"
    Then the response status should be 404

  Scenario: A removed user cannot sign in again (CLT-185)
    Given I am signed in as an admin
    When I DELETE "/api/users/editor@curiouslearning.org"
    Then the response status should be 204
    When I sign in with:
      """
      { "email": "editor@curiouslearning.org" }
      """
    Then the response status should be 403

  Scenario: Re-adding a removed email brings back the same user, who can sign in again (CLT-185)
    Given I am signed in as an admin
    When I DELETE "/api/users/editor@curiouslearning.org"
    And I POST "/api/users" with:
      """
      { "email": "Editor@CuriousLearning.org", "role": "contributor", "note": "Back again" }
      """
    Then the response status should be 201
    And the response header "Location" should be "/api/users/editor%40curiouslearning.org"
    And the response should match:
      """
      { "id": "b1000000-0000-4000-8000-000000000002", "email": "editor@curiouslearning.org", "role": "contributor", "note": "Back again", "addedBy": "admin@curiouslearning.org" }
      """
    And the user id "b1000000-0000-4000-8000-000000000002" should stand for "editor@curiouslearning.org", active
    Given I sign in with a session as an editor
    When I GET "/api/me"
    Then the response field "user.id" should equal "b1000000-0000-4000-8000-000000000002"
    And the response field "user.role" should equal "contributor"

  Scenario: A session from before a removal stays signed out after the user is added again (CLT-185)
    Given I sign in with a session as an editor
    And I remember the session cookie as "old"
    And I am signed in as an admin
    When I DELETE "/api/users/editor@curiouslearning.org"
    Then the response status should be 204
    When I POST "/api/users" with:
      """
      { "email": "editor@curiouslearning.org" }
      """
    Then the response status should be 201
    When I GET "/api/engines" with only the session cookie "old"
    Then the response status should be 401
    Given I sign in with a session as an editor
    When I GET "/api/me"
    Then the response field "user.id" should equal "b1000000-0000-4000-8000-000000000002"

  Scenario: An admin lists every user, active or deactivated, with their status (#117)
    Given I am signed in as an admin
    When I DELETE "/api/users/editor@curiouslearning.org"
    And I GET "/api/users?status=all"
    Then the response status should be 200
    And the response list should have "email" values "admin@curiouslearning.org, contributor@curiouslearning.org, editor@curiouslearning.org"
    And the response list should have "status" values "active, active, deactivated"
    And the response list should contain an item matching:
      """
      { "id": "b1000000-0000-4000-8000-000000000002", "email": "editor@curiouslearning.org", "role": "user", "status": "deactivated" }
      """
    And the response field "2.deactivatedAt" should match "^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z$"
    And the response field "0.deactivatedAt" should equal null

  Scenario: An admin lists only the deactivated users (#117)
    Given I am signed in as an admin
    When I GET "/api/users?status=deactivated"
    Then the response status should be 200
    And the response should be a list of 0 items
    When I DELETE "/api/users/editor@curiouslearning.org"
    And I GET "/api/users?status=deactivated"
    Then the response list should have "email" values "editor@curiouslearning.org"

  Scenario: Without a status the list stays the active users, each marked active (#117)
    Given I am signed in as an admin
    When I DELETE "/api/users/editor@curiouslearning.org"
    And I GET "/api/users"
    Then the response status should be 200
    And the response list should have "email" values "admin@curiouslearning.org, contributor@curiouslearning.org"
    And every item in the response list should have "status" equal to "active"
    And every item in the response list should have "deactivatedAt" equal to null
    When I GET "/api/users?status=active"
    Then the response list should have "email" values "admin@curiouslearning.org, contributor@curiouslearning.org"

  Scenario: An unknown status is refused (#117)
    Given I am signed in as an admin
    When I GET "/api/users?status=removed"
    Then the response status should be 400
    And the error code should be "VALIDATION_ERROR"

  Scenario: Only admins see the deactivated users (#117)
    Given I am signed in as an editor
    When I GET "/api/users?status=all"
    Then the response status should be 403
    And the error code should be "FORBIDDEN"

  Scenario: An admin lets a reviewer in, and takes them out again (Git Issue #61)
    Given I am not signed in
    When I POST "/api/session" with:
      """
      { "role": "asset-reviewer" }
      """
    Then the response status should be 403
    Given I am signed in as an admin
    When I POST "/api/users" with:
      """
      { "email": "reviewer@example.org", "role": "asset-reviewer", "reviewLanguages": ["fr"] }
      """
    Then the response status should be 201
    And the response should match:
      """
      { "email": "reviewer@example.org", "role": "asset-reviewer", "reviewLanguages": ["fr"], "status": "active" }
      """
    Given I am signed in as the unlisted user "reviewer@example.org"
    When I GET "/api/me"
    Then the response should match:
      """
      { "authenticated": true, "user": { "role": "asset-reviewer", "permissions": { "canUpload": false, "canEdit": false, "canManageUsers": false } } }
      """
    Given I am signed in as an admin
    When I DELETE "/api/users/reviewer@example.org"
    Then the response status should be 204
    Given I am signed in as the unlisted user "reviewer@example.org"
    When I GET "/api/me"
    Then the response field "authenticated" should equal false

  Scenario: A token from before someone was a reviewer does not work after it either (Git Issue #61)
    Given I use a bearer "edit" token owned by "contributor@curiouslearning.org"
    When I GET "/api/languages"
    Then the response status should be 200
    When an admin changes the role of "contributor@curiouslearning.org" to "game-reviewer" and then to "contributor"
    And I GET "/api/languages"
    Then the response status should be 401

  Scenario: A language deleted and created again is not its old reviewers' (Git Issue #61)
    Given I am signed in as an admin
    When I POST "/api/languages" with:
      """
      { "code": "de", "displayName": "German" }
      """
    And I POST "/api/users" with:
      """
      { "email": "reviewer@example.org", "role": "asset-reviewer", "reviewLanguages": ["fr", "de"] }
      """
    And I remember the response field "id" as "reviewer"
    And I DELETE "/api/languages/de"
    Then the response status should be 204
    And the audit log should hold one change "DELETE /api/languages/{code}" whose records include "de", "{{reviewer}}"
    When I GET "/api/users/reviewer@example.org"
    Then the response should match:
      """
      { "reviewLanguages": ["fr"] }
      """
    When I POST "/api/languages" with:
      """
      { "code": "de", "displayName": "German" }
      """
    Then the response status should be 201
    Given I am signed in as the unlisted user "reviewer@example.org"
    When I GET "/api/review/assets?language=de&type=word"
    Then the response status should be 403

  Scenario: A server whose reviewer accounts are switched off lets no reviewer in, and says so to an admin (Git Issue #61)
    Given reviewer accounts are switched off
    And I am signed in as an admin
    When I GET "/api/me"
    Then the response field "user.permissions.canAddReviewers" should equal false
    When I POST "/api/users" with:
      """
      { "email": "reviewer@example.org", "role": "asset-reviewer" }
      """
    Then the response status should be 400
    And the error code should be "BAD_REQUEST"
    When I PATCH "/api/users/editor@curiouslearning.org" with:
      """
      { "role": "game-reviewer", "expectedRole": "user" }
      """
    Then the response status should be 400
    And the error code should be "BAD_REQUEST"
    When I GET "/api/users/editor@curiouslearning.org"
    Then the response field "role" should equal "user"

  Scenario: Review languages for a staff member are a bad request (Git Issue #61)
    Given I am signed in as an admin
    When I PATCH "/api/users/editor@curiouslearning.org" with:
      """
      { "reviewLanguages": ["fr"], "expectedRole": "user" }
      """
    Then the response status should be 400
    And the error code should be "BAD_REQUEST"
