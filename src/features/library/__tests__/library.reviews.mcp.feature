Feature: The review tools (Git Issue #40, R-61)
  An AI client reads the review states and history of an asset and its recordings, sets AI checked and comments. The rules
  are in `library.reviews.service.feature`. Seed: grapheme "a" 10000000-…01 with sound 30000000-…01.

  @tool:library_list_reviews @tool:library_add_review
  Scenario: A token sets AI checked with a comment on an asset and on a recording, and reads both back
    Given an admin uploads an MPEG audio file to "/api/graphemes/10000000-0000-4000-8000-000000000001/sounds/30000000-0000-4000-8000-000000000001/audio"
    And an "edit" token owned by a "user"
    When I call the tool "library_add_review" with {"key":"en.grapheme.a","state":"aiChecked","comment":" clear "}
    Then the result is not an error
    And the result "state" equals "aiChecked"
    And the result "comment" equals "clear"
    And the result "via" equals "bearer"
    When I call the tool "library_list_reviews" with {"key":"en.grapheme.a"}
    Then the result "review.state" equals "aiChecked"
    And the result "review.changedSince" equals false
    And the result "recordings" has 1 item
    And the result "recordings.0.review.state" equals "notReviewed"
    And the result "reviews.0.createdBy" is a string
    And I remember the result field "recordings.0.id" as "version"
    When I call the tool "library_add_review" with {"audioVersionId":"{{version}}","state":"aiChecked"}
    Then the result "audioVersionId" equals "{{version}}"
    When I call the tool "library_list_reviews" with {"id":"10000000-0000-4000-8000-000000000001"}
    Then the result "recordings.0.review.state" equals "aiChecked"
    And the result "reviews" has 2 items
    When I call the tool "library_list_reviews" with {"key":"en.grapheme.a","limit":1,"offset":1}
    Then the result "reviews" has 1 item
    And the result "reviews.0.comment" equals "clear"
    And the result "total" equals 2
    And the result "limit" equals 1
    And the result "offset" equals 1

  @tool:library_add_review
  Scenario: Native reviewed is refused with what a token may do; an unclear target is VALIDATION
    Given an "edit" token owned by an "admin"
    When I call the tool "library_add_review" with {"key":"en.grapheme.a","state":"nativeReviewed"}
    Then the result is an error "FORBIDDEN"
    And the error message should include "a person signed in to the CMS sets it"
    When I call the tool "library_add_review" with {"state":"aiChecked"}
    Then the result is an error "VALIDATION"
    When I call the tool "library_add_review" with {"key":"en.grapheme.a","audioVersionId":"10000000-0000-4000-8000-0000000000ff","state":"aiChecked"}
    Then the result is an error "VALIDATION"
    When I call the tool "library_add_review" with {"key":"en.grapheme.a"}
    Then the result is an error "VALIDATION"

  @tool:library_list_reviews
  Scenario: An upload token reads reviews without their authors and adds none
    Given an admin sends POST "/api/library/assets/10000000-0000-4000-8000-000000000001/reviews" with {"state":"nativeReviewed"}
    And an "upload" token owned by an "admin"
    When I call the tool "library_list_reviews" with {"key":"en.grapheme.a"}
    Then the result "review.state" equals "nativeReviewed"
    And the result "reviews.0.createdBy" is a null
    When I call the tool "library_add_review" with {"key":"en.grapheme.a","comment":"hello"}
    Then the result is an error "FORBIDDEN"
    Given an "edit" token owned by an "admin"
    When I call the tool "library_add_review" with {"key":"en.grapheme.a","state":"aiChecked"}
    Then the result is an error "FORBIDDEN"
    And the error message should include "A person set "nativeReviewed", and a token cannot replace it"

  @tool:library_list_reviews @tool:library_add_review
  Scenario: A check of content that changed since it was read is a CONFLICT, and says to read it again
    Given an "edit" token owned by a "user"
    When I call the tool "library_list_reviews" with {"key":"en.grapheme.a"}
    Then the result "contentMarker" is a string
    And I remember the result field "contentMarker" as "read"
    When I call the tool "library_add_review" with {"key":"en.grapheme.a","state":"aiChecked","contentMarker":"{{read}}"}
    Then the result is not an error
    Given an admin sends PATCH "/api/graphemes/10000000-0000-4000-8000-000000000001" with {"text":"A"}
    When I call the tool "library_add_review" with {"key":"en.grapheme.a","state":"aiChecked","contentMarker":"{{read}}"}
    Then the result is an error "CONFLICT"
    And the error message should include "changed since it was read"
    And the error message should include "Call library_get_asset again"

  @tool:library_list_reviews
  Scenario: The history of a deleted asset is not read through MCP
    Given an admin sends POST "/api/words" with {"languageCode":"en","text":"ab","segments":[]}
    And I remember the REST response field "id" as "word"
    And an admin sends DELETE "/api/words/{{word}}" with {}
    And an "edit" token owned by a "user"
    When I call the tool "library_list_reviews" with {"id":"{{word}}"}
    Then the result is an error "NOT_FOUND"

  @tool:library_list_reviews @tool:library_add_review
  Scenario: The tools say which marker vouches for the content an agent checked
    Given an "edit" token owned by a "user"
    When I list the tools
    Then the listed tool "library_add_review" description should include "the contentMarker of the library_get_asset answer you checked"
    And the listed tool "library_add_review" input field "contentMarker" should be described with "of the library_get_asset answer you checked"
    And the listed tool "library_list_reviews" output field "contentMarker" should be described with "only when you read the content after it"
