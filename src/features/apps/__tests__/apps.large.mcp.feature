Feature: A 1 MB gameplay data document round-trips through MCP (CLT-158, PIN P4)
  The /api/mcp body limit is 8 MB, so a 1 MB document goes in with one app_contents_create. The read limit
  (MCP_MAX_RESULT_BYTES, 256 KB by default) is lower, so it comes back in parts: the whole document and its levels as
  outlines, then each level and each small top-level value whole. Put together, the parts equal what was sent. The
  document is the seeded starter levels with its puzzles repeated into 5 levels of about 210 KB each, so every level
  fits under the limit. Every call goes over HTTP, as a client sends it. A document is at most 5 MB, as on REST (T005).

  @tool:app_contents_create @tool:app_contents_get
  Scenario: A 1 MB document goes in with one call and comes back part by part, equal to what was sent
    Given an "edit" token owned by a "user"
    And a document of at least 1 MB built from the starter levels, with 5 levels under the read limit
    When I create it over HTTP with app_contents_create
    Then the create answered without the document, giving its size
    And REST holds the whole document
    When I read it back over HTTP with app_contents_get, following the outlines
    Then the parts put together equal the document
    And it took 15 reads, 2 of them outlines
    And every part that came back whole was at most the read limit

  # T005 (QA 1, security 2): /api/mcp takes 8 MB bodies, but a document is at most 5 MB, as on REST.
  @tool:app_contents_create
  Scenario: A document above REST's 5 MB is refused, as REST refuses it, and nothing is saved
    Given an "edit" token owned by a "user"
    And a document of at least 6 MB built from the starter levels, with 30 levels under the read limit
    When I try to create it over HTTP with app_contents_create
    Then the tool refused it with "VALIDATION" saying "a document can be at most 5242880 bytes, as on REST"
    And REST refuses the same document as too large
    And FTM still has 1 document

  @tool:app_contents_update
  Scenario: A path change that would make a document bigger than 5 MB is refused, and nothing is saved
    Given an "edit" token owned by a "user"
    And a document of at least 4 MB built from the starter levels, with 20 levels under the read limit
    When I create it over HTTP with app_contents_create
    And I try to replace "/Levels/0" over HTTP with a level of about 2 MB
    Then the tool refused it with "VALIDATION" saying "a document can be at most 5242880 bytes, as on REST"
    And the document still has 1 version
