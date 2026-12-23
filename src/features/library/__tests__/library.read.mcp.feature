Feature: Library read tools (spec 021, T015)
  The four library read tools answer what the REST library API answers for the same data, with absolute URLs.
  Seed: English graphemes a-z (10000000-0000-4000-8000-0000000000NN, key en.grapheme.<letter>) with phonemes and one
  sound each (30000000-...), no words, no audio.

  @tool:library_get_summary
  Scenario: The summary equals GET /api/library/summary
    Given an "upload" token owned by a "contributor"
    When I call the tool "library_get_summary" with {"language":"en"}
    Then the result equals the REST response of GET "/api/library/summary?language=en"
    And the result "counts.grapheme.total" equals 26

  @tool:library_get_summary
  Scenario: An unknown language is VALIDATION, naming the language
    Given an "upload" token owned by a "contributor"
    When I call the tool "library_get_summary" with {"language":"zz"}
    Then the result is an error "VALIDATION"
    And the error message should include "zz"
    When I call the tool "library_get_summary" with {}
    Then the result is an error "VALIDATION"

  @tool:library_list_assets
  Scenario: The list equals GET /api/library/assets for the same filters and paging
    Given an "upload" token owned by a "contributor"
    When I call the tool "library_list_assets" with {"language":"en","type":"grapheme","q":"a","limit":5,"offset":1}
    Then the result equals the REST response of GET "/api/library/assets?language=en&type=grapheme&q=a&limit=5&offset=1"
    When I call the tool "library_list_assets" with {"language":"en","type":"phoneme","audio":"missing","usedBy":"none","sort":"updatedAt"}
    Then the result equals the REST response of GET "/api/library/assets?language=en&type=phoneme&audio=missing&usedBy=none&sort=updatedAt"
    When I call the tool "library_list_assets" with {"language":"en","type":"grapheme","mediaDrafts":"none","limit":3}
    Then the result equals the REST response of GET "/api/library/assets?language=en&type=grapheme&mediaDrafts=none&limit=3"
    And the result "items.0.pendingMediaDrafts" equals 0

  @tool:library_list_assets
  Scenario: The limit is capped at 200 and defaults to 50
    Given an "upload" token owned by a "contributor"
    When I call the tool "library_list_assets" with {"language":"en","type":"grapheme"}
    Then the result "limit" equals 50
    When I call the tool "library_list_assets" with {"language":"en","type":"grapheme","limit":200}
    Then the result "limit" equals 200
    When I call the tool "library_list_assets" with {"language":"en","type":"grapheme","limit":201}
    Then the result is an error "VALIDATION"
    When I call the tool "library_list_assets" with {"language":"en","type":"grapheme","limit":0}
    Then the result is an error "VALIDATION"
    When I call the tool "library_list_assets" with {"language":"zz","type":"word"}
    Then the result is an error "VALIDATION"
    When I call the tool "library_list_assets" with {"language":"en","type":"wombat"}
    Then the result is an error "VALIDATION"

  @tool:library_list_assets
  Scenario: Audio URLs in the list are absolute
    Given an "upload" token owned by a "contributor"
    And an admin sends POST "/api/words" with {"languageCode":"en","text":"ab","segments":["30000000-0000-4000-8000-000000000001","30000000-0000-4000-8000-000000000002"]}
    And I remember the REST response field "id" as "ab"
    And an admin uploads an MPEG audio file to "/api/words/{{ab}}/audio"
    When I call the tool "library_list_assets" with {"language":"en","type":"word","audio":"linked"}
    Then the result "items.0.audioUrl" starts with "https://api.example.org/"

  @tool:library_get_asset
  Scenario: An asset by id or by key is the same asset, equal to the REST detail
    Given an "upload" token owned by a "contributor"
    When I call the tool "library_get_asset" with {"id":"10000000-0000-4000-8000-000000000003"}
    Then the result equals the REST response of GET "/api/library/assets/10000000-0000-4000-8000-000000000003"
    And the result "key" equals "en.grapheme.c"
    When I call the tool "library_get_asset" with {"key":"en.grapheme.c"}
    Then the result equals the REST response of GET "/api/library/assets/10000000-0000-4000-8000-000000000003"

  @tool:library_get_asset
  Scenario: A sound audio URL in the detail is absolute
    Given an "upload" token owned by a "contributor"
    And an admin uploads an MPEG audio file to "/api/graphemes/10000000-0000-4000-8000-000000000003/sounds/30000000-0000-4000-8000-000000000003/audio"
    When I call the tool "library_get_asset" with {"key":"en.grapheme.c"}
    Then the result "detail.sounds.0.audioUrl" starts with "https://api.example.org/"

  @tool:library_get_asset
  Scenario: Neither or both of id and key, a bad uuid, and unknown assets are errors
    Given an "upload" token owned by a "contributor"
    When I call the tool "library_get_asset" with {}
    Then the result is an error "VALIDATION"
    When I call the tool "library_get_asset" with {"id":"10000000-0000-4000-8000-000000000003","key":"en.grapheme.c"}
    Then the result is an error "VALIDATION"
    When I call the tool "library_get_asset" with {"id":"not-a-uuid"}
    Then the result is an error "VALIDATION"
    When I call the tool "library_get_asset" with {"id":"99999999-0000-4000-8000-000000000003"}
    Then the result is an error "NOT_FOUND"
    When I call the tool "library_get_asset" with {"key":"en.grapheme.nothing"}
    Then the result is an error "NOT_FOUND"

  @tool:library_get_asset_usages
  Scenario: Usages equal GET /api/library/assets/:id/usages, by id and by key
    Given an "upload" token owned by a "contributor"
    When I call the tool "library_get_asset_usages" with {"id":"10000000-0000-4000-8000-000000000003"}
    Then the result "usages" matches the REST response of GET "/api/library/assets/10000000-0000-4000-8000-000000000003/usages"
    When I call the tool "library_get_asset_usages" with {"key":"en.grapheme.c"}
    Then the result "usages" has 0 items
    When I call the tool "library_get_asset_usages" with {}
    Then the result is an error "VALIDATION"
    When I call the tool "library_get_asset_usages" with {"key":"en.grapheme.nothing"}
    Then the result is an error "NOT_FOUND"

  Scenario: An upload token can list and call all four read tools
    Given an "upload" token owned by an "admin"
    When I list the tools
    Then the listed tools should include "library_get_summary,library_list_assets,library_get_asset,library_get_asset_usages"
    And the listed tool "library_get_asset" should be annotated read-only

  @tool:library_get_asset
  Scenario: A key is matched after NFC normalisation, trimming and lower-casing the type and slug
    Given an "upload" token owned by a "contributor"
    When I call the tool "library_get_asset" with {"key":"  en.Grapheme.C "}
    Then the result "key" equals "en.grapheme.c"
    When I call the tool "library_get_asset_usages" with {"key":"EN.GRAPHEME.C"}
    Then the result is an error "NOT_FOUND"
    When I call the tool "library_get_asset_usages" with {"key":"en.GRAPHEME.C"}
    Then the result is not an error
