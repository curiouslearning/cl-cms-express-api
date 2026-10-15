Feature: Languages API
  As a CMS editor
  I want to manage the canonical language list
  So that uploads and manifests only target known languages

  Scenario: Listing languages with their game counts
    Given I am signed in as a contributor
    When I GET "/api/languages"
    Then the response status should be 200
    And the response should be a list of 5 items
    And the response list should contain an item matching:
      """
      { "code": "en", "displayName": "English", "gamesInProduction": 2, "gamesInDevelopment": 0 }
      """
    And the response list should contain an item matching:
      """
      { "code": "fr", "gamesInProduction": 0, "gamesInDevelopment": 1 }
      """

  Scenario: Fetching one language
    Given I am signed in as a contributor
    When I GET "/api/languages/es"
    Then the response status should be 200
    And the response should match:
      """
      { "code": "es", "displayNameNative": "Español", "gamesInProduction": 1 }
      """

  Scenario: Creating a language
    Given I am signed in as an editor
    When I POST "/api/languages" with:
      """
      { "code": "PT-br", "displayName": "Portuguese (Brazil)" }
      """
    Then the response status should be 201
    And the response header "Location" should be "/api/languages/pt-br"
    And the response should match:
      """
      { "code": "pt-br", "displayName": "Portuguese (Brazil)", "displayNameNative": "Portuguese (Brazil)", "tagId": "Portuguese (Brazil)" }
      """
    When I GET the returned location
    Then the response status should be 200

  Scenario: Language codes are unique
    Given I am signed in as an editor
    When I POST "/api/languages" with:
      """
      { "code": "en", "displayName": "English again" }
      """
    Then the response status should be 409
    And the error code should be "CONFLICT"

  Scenario Outline: Rejecting invalid language details
    Given I am signed in as an editor
    When I POST "/api/languages" with:
      """
      { "code": "<code>", "displayName": "<displayName>" }
      """
    Then the response status should be 400
    And the error code should be "VALIDATION_ERROR"

    Examples:
      | code        | displayName |
      | not a code! | Something   |
      | xx          |             |

  Scenario: Contributors cannot create languages
    Given I am signed in as a contributor
    When I POST "/api/languages" with:
      """
      { "code": "de", "displayName": "German" }
      """
    Then the response status should be 403

  Scenario: Editing a language's display fields
    Given I am signed in as an editor
    When I PATCH "/api/languages/fr" with:
      """
      { "displayNameNative": "Français (FR)", "description": "" }
      """
    Then the response status should be 200
    And the response should match:
      """
      { "code": "fr", "displayName": "French", "displayNameNative": "Français (FR)", "description": "" }
      """

  Scenario: The language code cannot be changed
    Given I am signed in as an editor
    When I PATCH "/api/languages/fr" with:
      """
      { "code": "fr-fr" }
      """
    Then the response status should be 400
    And the error code should be "VALIDATION_ERROR"

  Scenario: Editing a language that does not exist
    Given I am signed in as an editor
    When I PATCH "/api/languages/zz" with:
      """
      { "displayName": "Nothing" }
      """
    Then the response status should be 404

  Scenario: Deleting a language without content
    Given I am signed in as an editor
    When I DELETE "/api/languages/haitian-creole"
    Then the response status should be 204
    And the response body should be empty
    When I GET "/api/languages/haitian-creole"
    Then the response status should be 404

  Scenario: Languages with content cannot be deleted
    Given I am signed in as an admin
    When I DELETE "/api/languages/en"
    Then the response status should be 409
    And the error message should mention "has content"

  Scenario: Deleting a language that does not exist
    Given I am signed in as an admin
    When I DELETE "/api/languages/zz"
    Then the response status should be 404

  Scenario: A language with graphemes, phonemes or words cannot be deleted (spec 009)
    Given I am signed in as an editor
    When I POST "/api/phonemes" with:
      """
      { "languageCode": "haitian-creole", "label": "ou" }
      """
    And I remember the response field "id" as "phoneme"
    And I DELETE "/api/languages/haitian-creole"
    Then the response status should be 409
    And the error message should mention "graphemes, phonemes or words"
    When I DELETE "/api/phonemes/{{phoneme}}"
    And I DELETE "/api/languages/haitian-creole"
    Then the response status should be 204

  Scenario: A language that app contents use cannot be deleted (spec 010)
    Given I am signed in as an editor
    When I POST the English starter fixture as "Kreyòl levels" in "haitian-creole" to "/api/apps/40000000-0000-4000-8000-000000000001/contents"
    And I remember the response field "id" as "content"
    And I DELETE "/api/languages/haitian-creole"
    Then the response status should be 409
    And the error code should be "CONFLICT"
    And the error message should mention "app contents"
    When I DELETE "/api/apps/40000000-0000-4000-8000-000000000001/contents/{{content}}"
    And I DELETE "/api/languages/haitian-creole"
    Then the response status should be 204
