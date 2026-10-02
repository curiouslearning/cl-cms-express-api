Feature: Content uploads API
  As a CMS contributor or editor
  I want to upload engine, book and language-pack ZIPs
  So that new content versions reach the inventory in development

  Scenario: Uploading a language pack creates the next development version
    Given I am signed in as a contributor
    When I upload to "/api/content-items" with:
      | field        | value     |
      | kind         | lang      |
      | engineSlug   | ftm       |
      | langCode     | fr        |
      | versionNotes | New voice |
      | file         | @zip      |
    Then the response status should be 201
    And the response header "Location" should match "^/api/content-items/[0-9a-f-]{36}$"
    And the response should match:
      """
      { "item": { "kind": "lang", "engineSlug": "ftm", "langCode": "fr", "bookSlug": null, "version": 3,
                  "status": "development", "versionNotes": "New voice", "hasIcon": false,
                  "uploadedBy": "contributor@curiouslearning.org" },
        "deduped": false }
      """
    When I GET the returned location
    Then the response status should be 200
    And the response field "version" should equal 3

  Scenario: An uploaded icon is stored and served
    Given I am signed in as an editor
    When I upload to "/api/content-items" with:
      | field      | value |
      | kind       | lang  |
      | engineSlug | ftm   |
      | langCode   | sw    |
      | file       | @zip  |
      | icon       | @png  |
    Then the response status should be 201
    And the response field "item.hasIcon" should equal true
    And the response field "item.version" should equal 1
    When I GET the icon of the uploaded item
    Then the response status should be 200
    And the response header "Content-Type" should be "image/png"

  Scenario: Bearer upload tokens may upload
    Given I use a bearer "upload" token owned by "editor@curiouslearning.org"
    When I upload to "/api/content-items" with:
      | field      | value |
      | kind       | lang  |
      | engineSlug | ftm   |
      | langCode   | en    |
      | file       | @zip  |
    Then the response status should be 201
    And the response field "item.uploadedBy" should equal "editor@curiouslearning.org"

  Scenario Outline: Language uploads follow the reservation rules
    Given I am signed in as an editor
    When I upload to "/api/content-items" with:
      | field      | value        |
      | kind       | lang         |
      | engineSlug | <engine>     |
      | langCode   | <lang>       |
      | bookSlug   | <book>       |
      | file       | @zip         |
    Then the response status should be 400
    And the error message should mention "<message>"

    Examples:
      | engine       | lang | book      | message                    |
      | ftm          | xx   |           | Unknown language           |
      | crwp         | en   |           | requires a reserved core   |
      | crwp         | en   | not-a-book| Unknown core slug          |
      | ftm          | en   | the-cat   | does not use a core slug   |
      | letter-trace | en   |           | not initialized            |
      | nope         | en   |           | Reserve it before uploading|

  Scenario: A language pack for a three-tier engine names its book
    Given I am signed in as an editor
    When I upload to "/api/content-items" with:
      | field      | value     |
      | kind       | lang      |
      | engineSlug | crwp      |
      | bookSlug   | the-cat   |
      | langCode   | sw        |
      | file       | @zip      |
    Then the response status should be 201
    And the response field "item.bookSlug" should equal "the-cat"
    And the response field "item.bookTitle" should equal "The Cat"

  Scenario Outline: Malformed uploads are refused
    Given I am signed in as an editor
    When I upload to "/api/content-items" with:
      | field      | value  |
      | kind       | lang   |
      | engineSlug | ftm    |
      | langCode   | fr     |
      | file       | <file> |
      | icon       | <icon> |
    Then the response status should be 400
    And the error message should mention "<message>"

    Examples:
      | file  | icon  | message       |
      | @text | @png  | not a ZIP     |
      | @zip  | @text | not a PNG     |

  Scenario: A missing file is refused
    Given I am signed in as an editor
    When I upload to "/api/content-items" with:
      | field      | value |
      | kind       | lang  |
      | engineSlug | ftm   |
      | langCode   | fr    |
    Then the response status should be 400
    And the error message should mention "file"

  Scenario: A non-multipart upload is refused with 415
    Given I am signed in as an editor
    When I POST "/api/content-items" with:
      """
      { "kind": "lang", "engineSlug": "ftm", "langCode": "fr" }
      """
    Then the response status should be 415
    And the error code should be "UNSUPPORTED_MEDIA_TYPE"

  Scenario: An upload over the limit is refused with 413
    Given uploads are limited to 64 bytes
    And I am signed in as an editor
    When I upload to "/api/content-items" with:
      | field      | value |
      | kind       | lang  |
      | engineSlug | ftm   |
      | langCode   | fr    |
      | file       | @zip  |
    Then the response status should be 413
    And the error code should be "PAYLOAD_TOO_LARGE"

  Scenario: A rejected upload stores nothing
    Given I am signed in as an editor
    When I upload to "/api/content-items" with:
      | field      | value |
      | kind       | lang  |
      | engineSlug | ftm   |
      | langCode   | xx    |
      | file       | @zip  |
    And I GET "/api/content-items?engineSlug=ftm&langCode=xx"
    Then the response should be a list of 0 items
    When I GET "/api/content-items"
    Then the response should be a list of 13 items

  Scenario: An upload schedules a rebuild
    Given I am signed in as an editor
    When I upload to "/api/content-items" with:
      | field      | value |
      | kind       | lang  |
      | engineSlug | ftm   |
      | langCode   | fr    |
      | file       | @zip  |
    And I GET "/api/publishing"
    Then the response field "rebuild.requestId" should equal 4

  Scenario: The tile is added to the uploader's auto-add manifest
    Given I am signed in as a contributor
    When I upload to "/api/content-items" with:
      | field      | value |
      | kind       | lang  |
      | engineSlug | ftm   |
      | langCode   | en    |
      | file       | @zip  |
    Then the response status should be 201
    And the response field "autoAddedTo" should equal "a0000000-0000-4000-8000-000000000004"
    When I GET "/api/manifests/a0000000-0000-4000-8000-000000000004"
    Then the response field "entries" should contain a tile "ftm" "" "en"
    And the response field "entries" should be a list of 3 items

  Scenario: Uploading twice does not add the tile twice
    Given I am signed in as a contributor
    When I upload to "/api/content-items" with:
      | field      | value |
      | kind       | lang  |
      | engineSlug | ftm   |
      | langCode   | en    |
      | file       | @zip  |
    And I upload to "/api/content-items" with:
      | field      | value |
      | kind       | lang  |
      | engineSlug | ftm   |
      | langCode   | en    |
      | file       | @zip  |
    And I GET "/api/manifests/a0000000-0000-4000-8000-000000000004"
    Then the response field "entries" should be a list of 3 items

  Scenario: An uploader auto-adding to all-development sees the tile there
    Given I am signed in as an admin
    When I PATCH "/api/users/editor@curiouslearning.org" with:
      """
      { "autoAddManifest": "a0000000-0000-4000-8000-000000000001" }
      """
    And I am signed in as an editor
    And I upload to "/api/content-items" with:
      | field      | value   |
      | kind       | lang    |
      | engineSlug | crwp    |
      | bookSlug   | the-cat |
      | langCode   | sw      |
      | file       | @zip    |
    Then the response field "autoAddedTo" should equal "a0000000-0000-4000-8000-000000000001"
    When I GET "/api/manifests/a0000000-0000-4000-8000-000000000001"
    Then the response field "entries" should contain a tile "crwp" "the-cat" "sw"

  Scenario: A language manifest of another language is left alone
    Given I am signed in as an admin
    When I PATCH "/api/users/editor@curiouslearning.org" with:
      """
      { "autoAddManifest": "a0000000-0000-4000-8000-000000000002" }
      """
    And I am signed in as an editor
    And I upload to "/api/content-items" with:
      | field      | value |
      | kind       | lang  |
      | engineSlug | ftm   |
      | langCode   | sw    |
      | file       | @zip  |
    Then the response status should be 201
    And the response field "autoAddedTo" should equal null
    When I GET "/api/manifests/a0000000-0000-4000-8000-000000000002"
    Then the response field "entries" should not contain a tile "ftm" "" "sw"

  Scenario: An uploader without an auto-add manifest gets none
    Given I am signed in as an editor
    When I upload to "/api/content-items" with:
      | field      | value |
      | kind       | lang  |
      | engineSlug | ftm   |
      | langCode   | fr    |
      | file       | @zip  |
    Then the response status should be 201
    And the response field "autoAddedTo" should equal null
