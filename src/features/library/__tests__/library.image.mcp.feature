Feature: library_set_image and library_remove_image (spec 021, T023)
  A grapheme has one image (png, jpeg or webp, at most 5 MB decoded). No other asset type has one.
  Seed: English graphemes a-z (10000000-...NN) each with one sound; "c" is 03.

  @tool:library_set_image
  Scenario Outline: A png, jpeg or webp image set on a grapheme is a draft until a person accepts it (Git Issue #83)
    Given a base64 "<kind>" payload remembered as "img"
    And an "edit" token owned by a "user"
    When I call the tool "library_set_image" with {"key":"en.grapheme.c","mimeType":"<mime>","dataBase64":"{{img}}"}
    Then the result is not an error
    And the result "type" equals "grapheme"
    And the result "detail.hasImage" equals false
    And the result "mediaDrafts.0.field" equals "image"
    And the result "mediaDrafts.0.contentType" equals "<mime>"
    And I remember the result field "mediaDrafts.0.id" as "draft"
    Given an admin sends POST "/api/library/media-drafts/{{draft}}/accept" with {}
    When I call the tool "library_get_asset" with {"key":"en.grapheme.c"}
    Then the result "detail.hasImage" equals true
    When I call the tool "library_remove_image" with {"key":"en.grapheme.c"}
    Then the result is an error "FORBIDDEN"

    Examples:
      | kind | mime       |
      | png  | image/png  |
      | jpeg | image/jpeg |
      | webp | image/webp |

  @tool:library_set_image
  Scenario Outline: Anything else is VALIDATION and stores nothing
    Given a base64 "png" payload remembered as "img"
    And a base64 "png" payload of 5242881 bytes remembered as "big"
    And a base64 "text" payload remembered as "txt"
    And an "edit" token owned by a "user"
    When I call the tool "library_set_image" with {"key":"en.grapheme.c","mimeType":"<mime>","dataBase64":"<data>"}
    Then the result is an error "VALIDATION"
    When I call the tool "library_get_asset" with {"key":"en.grapheme.c"}
    Then the result "detail.hasImage" equals false

    Examples:
      | case              | mime        | data          |
      | another type      | image/gif   | {{img}}       |
      | an audio type     | audio/mpeg  | {{img}}       |
      | over 5 MB decoded | image/png   | {{big}}       |
      | empty             | image/png   |               |
      | invalid base64    | image/png   | not base64 !! |
      | text sent as png  | image/png   | {{txt}}       |

  @tool:library_set_image
  Scenario: Only a grapheme has an image
    Given a base64 "png" payload remembered as "img"
    And an "edit" token owned by a "user"
    And I call the tool "library_create_asset" with {"type":"syllable","language":"en","text":"ba"}
    When I call the tool "library_set_image" with {"key":"en.syllable.ba","mimeType":"image/png","dataBase64":"{{img}}"}
    Then the result is an error "VALIDATION"
    When I call the tool "library_set_image" with {"key":"en.phoneme.c","mimeType":"image/png","dataBase64":"{{img}}"}
    Then the result is an error "VALIDATION"
    When I call the tool "library_set_image" with {"mimeType":"image/png","dataBase64":"{{img}}"}
    Then the result is an error "VALIDATION"

  @tool:library_set_image
  Scenario: An upload token cannot see or call the image tools
    Given a base64 "png" payload remembered as "img"
    And an "upload" token owned by an "admin"
    When I list the tools
    Then the listed tools should not include "library_set_image,library_remove_image"
    When I call the tool "library_set_image" with {"key":"en.grapheme.c","mimeType":"image/png","dataBase64":"{{img}}"}
    Then the result is an error "FORBIDDEN"

  @tool:library_remove_image
  Scenario: An image is removed; removing none is harmless; other types are VALIDATION
    Given a base64 "png" payload remembered as "img"
    And an "edit" token owned by a "user"
    And I call the tool "library_set_image" with {"key":"en.grapheme.c","mimeType":"image/png","dataBase64":"{{img}}"}
    When I call the tool "library_remove_image" with {"key":"en.grapheme.c"}
    Then the result "removed" equals true
    When I call the tool "library_get_asset" with {"key":"en.grapheme.c"}
    Then the result "detail.hasImage" equals false
    When I call the tool "library_remove_image" with {"key":"en.grapheme.c"}
    Then the result "removed" equals true
    When I call the tool "library_remove_image" with {"key":"en.phoneme.c"}
    Then the result is an error "VALIDATION"
    When I call the tool "library_remove_image" with {"key":"en.grapheme.zz"}
    Then the result is an error "NOT_FOUND"
