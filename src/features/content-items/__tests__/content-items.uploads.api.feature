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
      | icon         | @png      |
    Then the response status should be 201
    And the response header "Location" should match "^/api/content-items/[0-9a-f-]{36}$"
    And the response should match:
      """
      { "item": { "kind": "lang", "engineSlug": "ftm", "langCode": "fr", "bookSlug": null, "version": 3,
                  "status": "development", "versionNotes": "New voice", "hasIcon": true,
                  "uploadedBy": "contributor@curiouslearning.org" },
        "deduped": false }
      """
    When I GET the returned location
    Then the response status should be 200
    And the response field "version" should equal 3

  Scenario: A language pack needs its icon; a refused upload keeps nothing and no new version (spec 029 Q6, T008)
    Given I am signed in as an editor
    And the content store holds "static/ping.txt"
    And the stores record their writes
    When I upload to "/api/content-items" with:
      | field      | value |
      | kind       | lang  |
      | engineSlug | ftm   |
      | langCode   | fr    |
      | file       | @zip  |
    Then the response status should be 400
    And the error code should be "BAD_REQUEST"
    And the error message should mention "A language pack needs its icon"
    And both stores should hold only what they held before
    When I upload to "/api/content-items" with:
      | field      | value |
      | kind       | lang  |
      | engineSlug | ftm   |
      | langCode   | fr    |
      | file       | @zip  |
      | icon       | @png  |
    Then the response status should be 201
    And the response field "item.version" should equal 3

  Scenario: Engine and book uploads need no icon (spec 029 T008)
    Given I am signed in as an editor
    When I upload to "/api/content-items" with:
      | field      | value  |
      | kind       | engine |
      | engineSlug | ftm    |
      | file       | @zip   |
    Then the response status should be 201
    When I upload to "/api/content-items" with:
      | field      | value   |
      | kind       | core    |
      | engineSlug | crwp    |
      | bookSlug   | the-cat |
      | file       | @zip    |
    Then the response status should be 201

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
      | icon       | @png  |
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
      | icon       | @png         |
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
      | icon       | @png      |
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
      | icon       | @png  |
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
      | icon       | @png  |
    And I GET "/api/content-items?engineSlug=ftm&langCode=xx"
    Then the response should be a list of 0 items
    When I GET "/api/content-items"
    Then the response should be a list of 13 items

  Scenario: An upload schedules no rebuild (spec 028, AC12)
    Given I am signed in as an editor
    When I upload to "/api/content-items" with:
      | field      | value |
      | kind       | lang  |
      | engineSlug | ftm   |
      | langCode   | fr    |
      | file       | @zip  |
      | icon       | @png  |
    Then the response status should be 201
    When I GET "/api/publishing"
    Then the response field "rebuild.requestId" should equal 3

  Scenario Outline: An upload adds the tile to no manifest (spec 028, AC12)
    Given I am signed in as an admin
    When I PATCH "/api/users/<uploader>" with:
      """
      { "autoAddManifest": "<manifest>" }
      """
    And I GET "/api/manifests/<manifest>"
    And I remember the response field "entries" as the JSON "before"
    And I am signed in as <role>
    And I upload to "/api/content-items" with:
      | field      | value       |
      | kind       | lang        |
      | engineSlug | <engine>    |
      | bookSlug   | <book>      |
      | langCode   | <lang>      |
      | file       | @zip        |
      | icon       | @png        |
    Then the response status should be 201
    And the response field "autoAddedTo" should equal null
    When I GET "/api/manifests/<manifest>"
    Then the response field "entries" should be exactly the remembered JSON "before"

    Examples:
      | uploader                          | role          | manifest                             | engine | book    | lang |
      | contributor@curiouslearning.org   | a contributor | a0000000-0000-4000-8000-000000000004 | ftm    |         | en   |
      | editor@curiouslearning.org        | an editor     | a0000000-0000-4000-8000-000000000001 | crwp   | the-cat | sw   |
      | editor@curiouslearning.org        | an editor     | a0000000-0000-4000-8000-000000000002 | ftm    |         | sw   |

  Scenario: The first engine upload initializes a reserved slug
    Given I am signed in as an editor
    When I upload to "/api/content-items" with:
      | field       | value                                        |
      | kind        | engine                                       |
      | engineSlug  | letter-trace                                 |
      | title       | Letter Trace                                 |
      | urlTemplate | https://apps.example.org/lt/?cr_lang={lang}  |
      | file        | @zip                                         |
    Then the response status should be 201
    And the response should match:
      """
      { "item": { "kind": "engine", "engineSlug": "letter-trace", "version": 1, "status": "development",
                  "engineTitle": "Letter Trace" } }
      """
    When I GET "/api/engine-slugs/letter-trace"
    Then the response should match:
      """
      { "initialized": true, "engine": { "title": "Letter Trace", "userType": "child", "hasCoreLevel": false,
        "orientation": "portrait", "urlTemplate": "https://apps.example.org/lt/?cr_lang={lang}", "cacheable": true } }
      """

  Scenario: A new engine needs a title and a URL template
    Given I am signed in as an editor
    When I upload to "/api/content-items" with:
      | field      | value        |
      | kind       | engine       |
      | engineSlug | letter-trace |
      | file       | @zip         |
    Then the response status should be 400
    And the error message should mention "title and urlTemplate"

  Scenario: Engine uploads need a reserved slug
    Given I am signed in as an editor
    When I upload to "/api/content-items" with:
      | field       | value                  |
      | kind        | engine                 |
      | engineSlug  | unreserved             |
      | title       | Nope                   |
      | urlTemplate | https://x.org/?l={lang} |
      | file        | @zip                   |
    Then the response status should be 400
    And the error message should mention "Reserve it before uploading"

  Scenario: Contributors cannot change an initialized engine's settings
    Given I am signed in as a contributor
    When I upload to "/api/content-items" with:
      | field       | value     |
      | kind        | engine    |
      | engineSlug  | ftm       |
      | orientation | portrait  |
      | file        | @zip      |
    Then the response status should be 403
    When I upload to "/api/content-items" with:
      | field      | value  |
      | kind       | engine |
      | engineSlug | ftm    |
      | file       | @zip   |
    Then the response status should be 201
    And the response field "item.version" should equal 3

  Scenario: Editors update only the settings they send
    Given I am signed in as an editor
    When I upload to "/api/content-items" with:
      | field      | value                 |
      | kind       | engine                |
      | engineSlug | ftm                   |
      | title      | Feed The Monster 2    |
      | file       | @zip                  |
    Then the response status should be 201
    When I GET "/api/engines/ftm"
    Then the response should match:
      """
      { "title": "Feed The Monster 2", "orientation": "landscape", "hasCoreLevel": false }
      """

  Scenario: Re-uploading an engine with new settings keeps its cacheable setting (spec 029)
    Given I am signed in as an editor
    When I PATCH "/api/engines/ftm" with:
      """
      { "cacheable": false }
      """
    And I upload to "/api/content-items" with:
      | field      | value                 |
      | kind       | engine                |
      | engineSlug | ftm                   |
      | title      | Feed The Monster 2    |
      | file       | @zip                  |
    Then the response status should be 201
    When I GET "/api/engines/ftm"
    Then the response should match:
      """
      { "title": "Feed The Monster 2", "cacheable": false }
      """

  Scenario: A book upload creates the book under its reserved slug
    Given I am signed in as an editor
    When I POST "/api/core-slugs" with:
      """
      { "engineSlug": "crwp", "slug": "the-dog", "confirmed": true }
      """
    And I upload to "/api/content-items" with:
      | field      | value   |
      | kind       | core    |
      | engineSlug | crwp    |
      | bookSlug   | the-dog |
      | bookTitle  | The Dog |
      | file       | @zip    |
    Then the response status should be 201
    And the response should match:
      """
      { "item": { "kind": "core", "bookSlug": "the-dog", "bookTitle": "The Dog", "version": 1, "status": "development" } }
      """
    When I GET "/api/engines/crwp/cores"
    Then the response list should contain an item matching:
      """
      { "slug": "the-dog", "title": "The Dog" }
      """

  Scenario: A book without a title is named after its slug
    Given I am signed in as a contributor
    When I POST "/api/core-slugs" with:
      """
      { "engineSlug": "crwp", "slug": "the-bird", "confirmed": true }
      """
    And I upload to "/api/content-items" with:
      | field      | value    |
      | kind       | core     |
      | engineSlug | crwp     |
      | bookSlug   | the-bird |
      | file       | @zip     |
    Then the response status should be 201
    And the response field "item.bookTitle" should equal "the-bird"

  Scenario: Contributors cannot rename an existing book
    Given I am signed in as a contributor
    When I upload to "/api/content-items" with:
      | field      | value        |
      | kind       | core         |
      | engineSlug | crwp         |
      | bookSlug   | the-cat      |
      | bookTitle  | Another Name |
      | file       | @zip         |
    Then the response status should be 403
    When I upload to "/api/content-items" with:
      | field      | value   |
      | kind       | core    |
      | engineSlug | crwp    |
      | bookSlug   | the-cat |
      | bookTitle  | The Cat |
      | file       | @zip    |
    Then the response status should be 201
    And the response field "item.version" should equal 2

  Scenario: Editors may rename a book with a new version
    Given I am signed in as an editor
    When I upload to "/api/content-items" with:
      | field      | value           |
      | kind       | core            |
      | engineSlug | crwp            |
      | bookSlug   | the-cat         |
      | bookTitle  | The Clever Cat  |
      | file       | @zip            |
    Then the response status should be 201
    And the response field "item.bookTitle" should equal "The Clever Cat"

  Scenario Outline: Book uploads follow the reservation rules
    Given I am signed in as an editor
    When I upload to "/api/content-items" with:
      | field      | value    |
      | kind       | core     |
      | engineSlug | <engine> |
      | bookSlug   | <book>   |
      | file       | @zip     |
    Then the response status should be 400
    And the error message should mention "<message>"

    Examples:
      | engine | book     | message                     |
      | crwp   | the-fish | Unknown core slug           |
      | ftm    | a-book   | does not use a core content |

  Scenario: Retrying with the same key replays the first upload
    Given I am signed in as a contributor
    When I upload to "/api/content-items" with the idempotency key "retry-1":
      | field      | value |
      | kind       | lang  |
      | engineSlug | ftm   |
      | langCode   | fr    |
      | file       | @zip  |
      | icon       | @png  |
    Then the response status should be 201
    When I upload to "/api/content-items" with the idempotency key "retry-1":
      | field      | value |
      | kind       | lang  |
      | engineSlug | ftm   |
      | langCode   | fr    |
      | file       | @zip  |
      | icon       | @png  |
    Then the response status should be 200
    And the response field "deduped" should equal true
    And the response field "item.version" should equal 3
    When I GET "/api/content-items?engineSlug=ftm&langCode=fr"
    Then the response should be a list of 3 items

  Scenario: A key that is still being processed answers 409 with Retry-After
    Given the contributor has an upload with the idempotency key "busy-1" in progress
    And I am signed in as a contributor
    When I upload to "/api/content-items" with the idempotency key "busy-1":
      | field      | value |
      | kind       | lang  |
      | engineSlug | ftm   |
      | langCode   | fr    |
      | file       | @zip  |
      | icon       | @png  |
    Then the response status should be 409
    And the response header "Retry-After" should be "5"

  Scenario: A key reused for a different upload answers 409
    Given I am signed in as a contributor
    When I upload to "/api/content-items" with the idempotency key "reuse-1":
      | field      | value |
      | kind       | lang  |
      | engineSlug | ftm   |
      | langCode   | fr    |
      | file       | @zip  |
      | icon       | @png  |
    And I upload to "/api/content-items" with the idempotency key "reuse-1":
      | field      | value |
      | kind       | lang  |
      | engineSlug | ftm   |
      | langCode   | en    |
      | file       | @zip  |
      | icon       | @png  |
    Then the response status should be 409
    And the error message should mention "different upload"

  Scenario: A failed attempt releases its key
    Given I am signed in as a contributor
    When I upload to "/api/content-items" with the idempotency key "fail-1":
      | field      | value |
      | kind       | lang  |
      | engineSlug | ftm   |
      | langCode   | xx    |
      | file       | @zip  |
      | icon       | @png  |
    Then the response status should be 400
    When I upload to "/api/content-items" with the idempotency key "fail-1":
      | field      | value |
      | kind       | lang  |
      | engineSlug | ftm   |
      | langCode   | fr    |
      | file       | @zip  |
      | icon       | @png  |
    Then the response status should be 201

  Scenario: A malformed Idempotency-Key is a validation error
    Given I am signed in as a contributor
    When I upload to "/api/content-items" with the idempotency key "has space":
      | field      | value |
      | kind       | lang  |
      | engineSlug | ftm   |
      | langCode   | fr    |
      | file       | @zip  |
      | icon       | @png  |
    Then the response status should be 400
    And the error code should be "VALIDATION_ERROR"

  Scenario: An interrupted upload leaves no temporary file and releases its key
    Given uploads stream to a scratch temporary directory
    And I am signed in as a contributor
    When I start an upload with the idempotency key "abort-1" and disconnect midway
    Then a temporary upload file should have existed before the disconnect
    And the scratch temporary directory should become empty
    And no file should have been stored
    When I upload to "/api/content-items" with the idempotency key "abort-1":
      | field      | value |
      | kind       | lang  |
      | engineSlug | ftm   |
      | langCode   | fr    |
      | file       | @zip  |
      | icon       | @png  |
    Then the response status should be 201

  Scenario: An idempotency key belongs to its uploader
    Given I am signed in as a contributor
    When I upload to "/api/content-items" with the idempotency key "shared-1":
      | field      | value |
      | kind       | lang  |
      | engineSlug | ftm   |
      | langCode   | fr    |
      | file       | @zip  |
      | icon       | @png  |
    Then the response status should be 201
    Given I am signed in as an editor
    When I upload to "/api/content-items" with the idempotency key "shared-1":
      | field      | value |
      | kind       | lang  |
      | engineSlug | ftm   |
      | langCode   | fr    |
      | file       | @zip  |
      | icon       | @png  |
    Then the response status should be 201
    And the response field "deduped" should equal false
    And the response field "item.uploadedBy" should equal "editor@curiouslearning.org"

  Scenario: A malformed upload body releases its key before the response
    Given I am signed in as a contributor
    When I upload to "/api/content-items" with the idempotency key "malformed-1":
      | field      | value |
      | engineSlug | ftm   |
      | file       | @zip  |
    Then the response status should be 400
    When I upload to "/api/content-items" with the idempotency key "malformed-1":
      | field      | value |
      | kind       | lang  |
      | engineSlug | ftm   |
      | langCode   | fr    |
      | file       | @zip  |
      | icon       | @png  |
    Then the response status should be 201

  Scenario: Parallel uploads of one tile get consecutive versions
    Given I am signed in as an editor
    When I upload a language pack for "ftm" "fr" 2 times at the same time
    Then the parallel uploads should all succeed with versions "3, 4"

  Scenario: Fields may arrive after the file
    Given I am signed in as an editor
    When I upload to "/api/content-items" with:
      | field      | value |
      | file       | @zip  |
      | icon       | @png  |
      | kind       | lang  |
      | engineSlug | ftm   |
      | langCode   | fr    |
    Then the response status should be 201
    And the response field "item.version" should equal 3

  Scenario: An upload over the limit stores nothing
    Given uploads are limited to 64 bytes and stream to a scratch temporary directory
    And I am signed in as an editor
    When I upload to "/api/content-items" with:
      | field      | value |
      | kind       | lang  |
      | engineSlug | ftm   |
      | langCode   | fr    |
      | file       | @zip  |
      | icon       | @png  |
    Then the response status should be 413
    And no file should have been stored
    And the scratch temporary directory should become empty
    When I GET "/api/content-items"
    Then the response should be a list of 13 items
    When I GET "/api/content-items?engineSlug=ftm&langCode=fr"
    Then the response should be a list of 2 items

  Scenario: A slow claim release is still awaited before the error response
    Given releasing an idempotency claim takes 100 ms
    And I am signed in as a contributor
    When I upload to "/api/content-items" with the idempotency key "slow-release-1":
      | field      | value |
      | engineSlug | ftm   |
      | file       | @zip  |
    Then the response status should be 400
    When I upload to "/api/content-items" with the idempotency key "slow-release-1":
      | field      | value |
      | kind       | lang  |
      | engineSlug | ftm   |
      | langCode   | fr    |
      | file       | @zip  |
      | icon       | @png  |
    Then the response status should be 201

  Scenario: A slow claim release after a failure inside the upload service is still awaited
    Given releasing an idempotency claim takes 100 ms
    And I am signed in as a contributor
    When I upload to "/api/content-items" with the idempotency key "slow-release-2":
      | field      | value   |
      | kind       | lang    |
      | engineSlug | no-such |
      | langCode   | fr      |
      | file       | @zip    |
      | icon       | @png    |
    Then the response status should be 400
    When I upload to "/api/content-items" with the idempotency key "slow-release-2":
      | field      | value |
      | kind       | lang  |
      | engineSlug | ftm   |
      | langCode   | fr    |
      | file       | @zip  |
      | icon       | @png  |
    Then the response status should be 201

  Scenario: Two requests racing on one key: the second waits its turn, then replays the first
    Given I am signed in as a contributor
    When a first upload with the idempotency key "race-1" is still storing its file
    And a second identical upload with the key "race-1" arrives
    Then the second upload should be refused with 409 and a Retry-After header
    When the first upload finishes
    Then the first upload should have answered 201
    When a third identical upload with the key "race-1" arrives
    Then it should replay the first upload with 200

  # Spec 028 (CLT-204): every upload also extracts its pack into the public content store.

  Scenario: A language upload stores its pack and icon in the content store and records them
    Given I am signed in as an editor
    And the stores record their writes
    When I upload to "/api/content-items" with:
      | field      | value |
      | kind       | lang  |
      | engineSlug | ftm   |
      | langCode   | fr    |
      | file       | @zip  |
      | icon       | @png  |
    Then the response status should be 201
    And the uploaded item's pack manifest should be valid and every listed file stored
    And the content store should hold the uploaded item's icon as "@png" typed "image/png" with Cache-Control "public, max-age=31536000, immutable"
    And the content store should hold no ZIP
    And the uploads store should still hold the uploaded item's ZIP and icon
    And the uploaded item should record its pack and the icon "@png"
    And the response item should not show the pack statistics

  Scenario: An engine upload records its pack and no icon
    Given I am signed in as an editor
    When I upload to "/api/content-items" with:
      | field      | value  |
      | kind       | engine |
      | engineSlug | ftm    |
      | file       | @zip   |
    Then the response status should be 201
    And the uploaded item's pack manifest should be valid and every listed file stored
    And the uploaded item should record its pack and no icon

  Scenario Outline: A refused ZIP is answered 400 and leaves both stores as they were
    Given I am signed in as an editor
    And the content store holds "static/ping.txt"
    And the stores record their writes
    When I upload to "/api/content-items" with:
      | field      | value  |
      | kind       | lang   |
      | engineSlug | ftm    |
      | langCode   | fr     |
      | file       | <zip>  |
      | icon       | @png   |
    Then the response status should be 400
    And the error message should mention "<message>"
    And both stores should hold only what they held before
    When I GET "/api/content-items"
    Then the response should be a list of 13 items

    Examples:
      | zip         | message                                                                     |
      | @zip-slip   | ZIP entry "../evil.js" points outside the pack. Remove it and upload again. |
      | @case-clash | Two files differ only by upper/lower case: "Img/A.png" and "img/a.png".     |

  Scenario: A content store failing halfway is answered 503 and leaves both stores as they were
    Given I am signed in as an editor
    And the content store holds "static/ping.txt"
    And the stores record their writes
    And the content store fails its 1st write
    When I upload to "/api/content-items" with:
      | field      | value |
      | kind       | lang  |
      | engineSlug | ftm   |
      | langCode   | fr    |
      | file       | @zip  |
      | icon       | @png  |
    Then the response status should be 503
    And the error message should be like "^Could not store \".+\" from the ZIP\. Nothing was kept; try again\.$" and name no key or id
    And both stores should hold only what they held before
    When I GET "/api/content-items"
    Then the response should be a list of 13 items

  Scenario: A private ZIP write failing after the extraction removes the pack (manifest first) and the content icon
    Given I am signed in as an editor
    And the stores record their writes
    And the uploads store fails to store ZIPs
    When I upload to "/api/content-items" with:
      | field      | value |
      | kind       | lang  |
      | engineSlug | ftm   |
      | langCode   | fr    |
      | file       | @zip  |
      | icon       | @png  |
    Then the response status should be 503
    And the error message should be like "^Could not store the uploaded ZIP\. Nothing was kept; try again\.$" and name no key or id
    And the first content delete should be the pack manifest, and every content write deleted
    And both stores should hold only what they held before

  Scenario: A replayed upload writes nothing to either store
    Given I am signed in as an editor
    And the stores record their writes
    When I upload to "/api/content-items" with the idempotency key "pack-replay-1":
      | field      | value |
      | kind       | lang  |
      | engineSlug | ftm   |
      | langCode   | fr    |
      | file       | @zip  |
      | icon       | @png  |
    Then the response status should be 201
    Given I forget the recorded writes
    When I upload to "/api/content-items" with the idempotency key "pack-replay-1":
      | field      | value |
      | kind       | lang  |
      | engineSlug | ftm   |
      | langCode   | fr    |
      | file       | @zip  |
      | icon       | @png  |
    Then the response status should be 200
    And the response field "deduped" should equal true
    And no store should have been written

  Scenario: Closing the browser tab during the extraction does not stop the upload
    Given I am signed in as an editor
    And content store writes wait until released
    When a language upload is sent and the client disconnects while its pack is being extracted
    Then there should eventually be 3 "ftm" "fr" language packs

  Scenario: The pack limits come from the settings (spec 028, decision C)
    Given the API allows packs of at most 1 file
    And I am signed in as an editor
    When I upload to "/api/content-items" with:
      | field      | value      |
      | kind       | lang       |
      | engineSlug | ftm        |
      | langCode   | fr         |
      | file       | @two-files |
      | icon       | @png       |
    Then the response status should be 400
    And the error message should mention "The ZIP has 2 files; the limit is 1 (setting PACK_MAX_FILES)."

  Scenario: A server shutdown during the extraction answers 503 and leaves both stores as they were (spec 028, FR-017)
    Given the API is told when the server shuts down
    And I am signed in as an editor
    And the content store holds "static/ping.txt"
    And the stores record their writes
    And content store writes wait until released
    When a language upload is sent and the server starts shutting down while its pack is being extracted
    Then the response status should be 503
    And the error message should mention "The server is restarting. Upload again in a minute."
    And both stores should hold only what they held before
    When I GET "/api/content-items"
    Then the response should be a list of 13 items

  Scenario: The API runs at most 2 extractions at once; a third upload waits, then completes (FR-018, QA D7)
    Given I am signed in as an editor
    And content store writes wait until released
    And the stores record their writes
    When three language uploads are sent at once
    Then only 2 uploads should have started writing to the content store
    When the content store writes are released
    Then all three uploads should answer 201

  Scenario: An engine ZIP's schema becomes the linked app's proposal, never a version (Git Issue #119)
    Given I am signed in as an admin
    When I POST "/api/apps" with:
      """
      { "name": "Orchard", "url": "https://orchard.example.org/", "engineSlug": "ftm",
        "schema": { "x-schema-version": "1.0.0", "type": "object", "additionalProperties": false, "properties": { "title": { "type": "string" } } } }
      """
    Then the response status should be 201
    And I remember the response field "id" as "orchard"
    Given I am signed in as a contributor
    When I upload to "/api/content-items" with:
      | field      | value               |
      | kind       | engine              |
      | engineSlug | ftm                 |
      | file       | @engine-with-schema |
    Then the response status should be 201
    And the response should match:
      """
      { "schema": { "outcome": "proposed" }, "requirements": { "outcome": "none" } }
      """
    And the response field "schema.appId" should be the remembered "orchard"
    And I remember the response field "item.id" as "upload"
    When I GET "/api/apps/{{orchard}}/schema/proposal"
    Then the response should match:
      """
      { "engineSlug": "ftm", "ok": true, "definition": { "schemaVersion": "9.0.0" } }
      """
    And the response field "contentItemId" should be the remembered "upload"
    When I GET "/api/apps/{{orchard}}/schema/versions"
    Then the response list should have "revision" values "1"

  Scenario: A schema equal to the app's latest version stores nothing (Git Issue #119)
    Given I am signed in as an admin
    When I POST "/api/apps" with:
      """
      { "name": "Orchard", "url": "https://orchard.example.org/", "engineSlug": "ftm",
        "schema": { "x-schema-version": "9.0.0", "type": "object", "additionalProperties": false, "properties": { "title": { "type": "string" } } } }
      """
    And I remember the response field "id" as "orchard"
    When I upload to "/api/content-items" with:
      | field      | value               |
      | kind       | engine              |
      | engineSlug | ftm                 |
      | file       | @engine-with-schema |
    Then the response should match:
      """
      { "schema": { "outcome": "unchanged", "revision": 1 } }
      """
    And the response field "schema.appId" should be the remembered "orchard"
    When I GET "/api/apps/{{orchard}}/schema/proposal"
    Then the response status should be 404

  Scenario: An engine without a linked app, a broken schema file and a language pack (Git Issue #119)
    Given I am signed in as an editor
    When I upload to "/api/content-items" with:
      | field      | value               |
      | kind       | engine              |
      | engineSlug | ftm                 |
      | file       | @engine-with-schema |
    Then the response status should be 201
    And the response field "schema" should equal {"outcome":"unlinked"}
    When I upload to "/api/content-items" with:
      | field      | value                      |
      | kind       | engine                     |
      | engineSlug | ftm                        |
      | file       | @engine-with-broken-schema |
    Then the response status should be 201
    And the response field "schema.outcome" should equal "invalid"
    And the response field "schema.message" should match "is not JSON"
    When I upload to "/api/content-items" with:
      | field      | value |
      | kind       | engine |
      | engineSlug | ftm   |
      | file       | @zip  |
    Then the response field "schema" should equal {"outcome":"none"}
    When I upload to "/api/content-items" with:
      | field      | value |
      | kind       | lang  |
      | engineSlug | ftm   |
      | langCode   | fr    |
      | file       | @zip  |
      | icon       | @png  |
    Then the response status should be 201
    And the response field "schema" should equal null
