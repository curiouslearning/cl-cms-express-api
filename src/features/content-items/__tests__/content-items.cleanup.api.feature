Feature: Safe clean-up of superseded versions (spec 035, CLT-213 AC13)
  /api/content-items/superseded keeps the newest 2 versions of every slot and every version the last 10 revisions
  use, versions the old flow left in production (Git Issue #45) and, since #121, every version a manifest pins. In the
  mock data every slot has at most 2 versions; the French Feed The Monster pack has versions 1 (c0000000-0000-4000-8000-000000000005) and 2 (…006),
  both development, so the scenarios upload versions 3 and 4.

  Scenario: Nothing is superseded while every slot has 2 versions or fewer
    Given I am signed in as a contributor
    When I GET "/api/content-items/superseded"
    Then the response status should be 200
    And the response should match:
      """
      { "scanned": 13, "freedBytes": 0, "items": [] }
      """

  Scenario: The preview lists the versions older than the newest 2, except the one the French manifest pins (#121 Story 6, scenario 2)
    Given a new version of the "ftm" language pack of "fr" is uploaded
    And a new version of the "ftm" language pack of "fr" is uploaded
    And I am signed in as a contributor
    When I GET "/api/content-items/superseded"
    Then the response status should be 200
    And the response field "scanned" should equal 15
    And the response field "freedBytes" should equal 40100000
    And the response field "items" should be a list whose "id" values are "c0000000-0000-4000-8000-000000000005"

  Scenario: Removing deletes the old versions with their stored and public files and keeps the newest 2 and the pinned one (#121 Story 6, scenario 2)
    Given a new version of the "ftm" language pack of "fr" is uploaded
    And a new version of the "ftm" language pack of "fr" is uploaded
    And the content store holds the public files of content item "c0000000-0000-4000-8000-000000000005"
    And I note the stored files of content item "c0000000-0000-4000-8000-000000000005"
    And I am signed in as an editor
    When I DELETE "/api/content-items/superseded"
    Then the response status should be 204
    And the noted stored files should be gone
    And the public files of content item "c0000000-0000-4000-8000-000000000005" should be gone
    When I GET "/api/content-items/c0000000-0000-4000-8000-000000000005"
    Then the response status should be 404
    When I GET "/api/content-items/c0000000-0000-4000-8000-000000000006"
    Then the response status should be 200
    When I GET "/api/languages/fr/apps"
    Then the response field "apps.0.packs.1.id" should equal "c0000000-0000-4000-8000-000000000006"

  Scenario: A version a recent revision uses stays, even when it is older than the newest 2
    Given the language "fr" can be published with the app "ftm"
    And I am signed in as an editor
    And I POST "/api/revisions"
    And a new version of the "ftm" language pack of "fr" is uploaded
    And a new version of the "ftm" language pack of "fr" is uploaded
    When I DELETE "/api/content-items/superseded"
    Then the response status should be 204
    When I GET "/api/content-items/c0000000-0000-4000-8000-000000000005"
    Then the response status should be 404
    When I GET "/api/content-items/c0000000-0000-4000-8000-000000000006"
    Then the response status should be 200

  Scenario: A contributor may not remove superseded versions
    Given I am signed in as a contributor
    When I DELETE "/api/content-items/superseded"
    Then the response status should be 403

  Scenario Outline: A bearer token cannot remove superseded versions (spec 083)
    Given a new version of the "ftm" language pack of "fr" is uploaded
    And a new version of the "ftm" language pack of "fr" is uploaded
    And I use a bearer "<permission>" token owned by "admin@curiouslearning.org"
    When I DELETE "/api/content-items/superseded"
    Then the response status should be 403
    And the error code should be "FORBIDDEN"
    And the error message should mention "requires a signed-in session"
    When I GET "/api/content-items/superseded"
    Then the response field "items" should be a list whose "id" values are "c0000000-0000-4000-8000-000000000005"

    Examples:
      | permission |
      | edit       |
      | upload     |

  Scenario: An editor with a real session can still remove superseded versions (spec 083)
    Given a new version of the "ftm" language pack of "fr" is uploaded
    And a new version of the "ftm" language pack of "fr" is uploaded
    And I sign in with a session as an editor
    When I DELETE "/api/content-items/superseded"
    Then the response status should be 204
    When I GET "/api/content-items/superseded"
    Then the response field "items" should be a list whose "id" values are ""
