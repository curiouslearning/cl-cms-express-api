Feature: Gameplay data tools: creating, changing, preparing, re-resolving and deleting documents (CLT-158)
  The edit tools call the apps service the REST routes use, so a write follows REST's rules: the document is checked
  against the schema on every save, `data` writes one new immutable version, a rename alone writes none. A token's
  version is a draft (Git Issue #120): it waits for a person to accept it in the CMS, and the game keeps being served
  the live version. They need an `edit` token whose owner is an editor. A refusal the service answers with a 422 is a
  VALIDATION error with REST's message and details (PIN P11). Write results leave the document out (PIN P3). The seed:
  Feed The Monster (40000000-0000-4000-8000-000000000001, revision 1), and "English – starter levels"
  (50000000-0000-4000-8000-000000000001, "en"), whose only version is 70000000-0000-4000-8000-000000000001.

  @tool:app_contents_create
  Scenario: An editor's edit token creates a document as POST /api/apps/:id/contents does, as a draft the game is not served
    Given the app is rebuilt with {"publicApiBase":"https://api.example.org"}
    And an "edit" token owned by a "user"
    And I remember the REST document of GET "/api/apps/40000000-0000-4000-8000-000000000001/contents/50000000-0000-4000-8000-000000000001" as "starter"
    When I call the tool "app_contents_create" with {"appId":"40000000-0000-4000-8000-000000000001","name":"English – MCP copy","language":"en","data":{{starter}}}
    Then the result is not an error
    And the result has no "data"
    And the result "name" equals "English – MCP copy"
    And the result "langCode" equals "en"
    And the result "version.schemaRevision" equals 1
    And the result "version.draftStatus" equals "pending"
    And the result "version.served" equals false
    And the result "publicStatus" equals "missing-version"
    And the result "proposed" equals true
    And I remember the result field "id" as "copy"
    And the REST status of GET "/api/apps/40000000-0000-4000-8000-000000000001/contents/{{copy}}" is 404
    And the REST response of GET "/api/apps/40000000-0000-4000-8000-000000000001/contents/{{copy}}?draft=true" without "data" matches the result apart from "bytes"
    And the REST document of GET "/api/apps/40000000-0000-4000-8000-000000000001/contents/{{copy}}?draft=true" equals the remembered "starter"
    And the size of the slice "" of the REST document of GET "/api/apps/40000000-0000-4000-8000-000000000001/contents/{{copy}}?draft=true" is the result "bytes"
    And the app should have logged 1 "mcp tool write" line for "app_contents_create" with "contentId" equal to "{{copy}}" and ok true
    And the app should have logged 1 "mcp tool write" line for "app_contents_create" with "appId" equal to "40000000-0000-4000-8000-000000000001" and ok true

  @tool:app_contents_create
  Scenario: A document that does not match the schema is refused with REST's message and details, and nothing is created
    Given an "edit" token owned by a "user"
    When I call the tool "app_contents_create" with {"appId":"40000000-0000-4000-8000-000000000001","name":"Broken","language":"en","data":{"title":"No levels"}}
    Then the result is an error "VALIDATION"
    And the error message should include "Content does not match the schema version 2.1.0 (revision 1"
    And the error message should include "apps_get_schema gives the schema it must match"
    And the REST answer to POST "/api/apps/40000000-0000-4000-8000-000000000001/contents" with {"name":"Broken","langCode":"en","data":{"title":"No levels"}} is a 422 with the error's message and details
    And the REST response of GET "/api/apps/40000000-0000-4000-8000-000000000001/contents" has 1 item
    And the app should have logged 1 "mcp tool write" line for "app_contents_create" with "appId" equal to "40000000-0000-4000-8000-000000000001" and ok false

  @tool:app_contents_create
  Scenario: A name already used in that language is a CONFLICT that points to the list, not to a dry run
    Given an "edit" token owned by a "user"
    And I remember the REST document of GET "/api/apps/40000000-0000-4000-8000-000000000001/contents/50000000-0000-4000-8000-000000000001" as "starter"
    When I call the tool "app_contents_create" with {"appId":"40000000-0000-4000-8000-000000000001","name":"English – starter levels","language":"en","data":{{starter}}}
    Then the result is an error "CONFLICT"
    And the error message should include "A content named "English – starter levels" already exists for this app in "en""
    And the error message should include "Choose another name"
    And the error message should not include "dry run"

  @tool:app_contents_create
  Scenario Outline: Refusals of a create: <case>
    Given an "edit" token owned by a "user"
    And I remember the REST document of GET "/api/apps/40000000-0000-4000-8000-000000000001/contents/50000000-0000-4000-8000-000000000001" as "starter"
    When I call the tool "app_contents_create" with <input>
    Then the result is an error "<code>"
    And the error message should include "<message>"

    Examples:
      | case               | input                                                                                                                                  | code       | message                                         |
      | unknown language   | {"appId":"40000000-0000-4000-8000-000000000001","name":"X","language":"zz","data":{{starter}}}                                        | VALIDATION | Unknown language "zz"                           |
      | unknown revision   | {"appId":"40000000-0000-4000-8000-000000000001","name":"X","language":"en","data":{{starter}},"schemaRevision":2}                     | VALIDATION | has no schema revision 2. Leave schemaRevision out |
      | unknown app        | {"appId":"40000000-0000-4000-8000-000000000099","name":"X","language":"en","data":{{starter}}}                                        | NOT_FOUND  | Call apps_list for the schema app ids           |
      | data not an object | {"appId":"40000000-0000-4000-8000-000000000001","name":"X","language":"en","data":[]}                                                 | VALIDATION | does not match the tool schema                  |
      | REST's langCode    | {"appId":"40000000-0000-4000-8000-000000000001","name":"X","langCode":"en","data":{{starter}}}                                        | VALIDATION | does not match the tool schema                  |
      | no name            | {"appId":"40000000-0000-4000-8000-000000000001","language":"en","data":{{starter}}}                                                   | VALIDATION | does not match the tool schema                  |

  @tool:app_contents_update
  Scenario: The whole document as data writes one new version, recording the version it was based on
    Given an "edit" token owned by a "user"
    And I remember the REST document of GET "/api/apps/40000000-0000-4000-8000-000000000001/contents/50000000-0000-4000-8000-000000000001" as "starter"
    When I call the tool "app_contents_update" with {"appId":"40000000-0000-4000-8000-000000000001","contentId":"50000000-0000-4000-8000-000000000001","data":{{starter}},"basedOnVersionId":"70000000-0000-4000-8000-000000000001"}
    Then the result is not an error
    And the result has no "data"
    And the result "version.source" equals "editor"
    And the result "version.basedOnVersionId" equals "70000000-0000-4000-8000-000000000001"
    And the result "version.draftStatus" equals "pending"
    And the result "version.served" equals false
    And the REST response of GET "/api/apps/40000000-0000-4000-8000-000000000001/contents/50000000-0000-4000-8000-000000000001/versions" has 2 items

  @tool:app_contents_update
  Scenario: A path and a value change only that value in one new draft, and the public URL keeps serving the live version (PIN P5, Git Issue #120)
    Given an "edit" token owned by a "user"
    And I remember the REST document of GET "/api/apps/40000000-0000-4000-8000-000000000001/contents/50000000-0000-4000-8000-000000000001" as "starter"
    When I call the tool "app_contents_update" with {"appId":"40000000-0000-4000-8000-000000000001","contentId":"50000000-0000-4000-8000-000000000001","path":"/Levels/0/LevelMeta/LetterGroup","value":5}
    Then the result is not an error
    And the result "version.basedOnVersionId" equals "70000000-0000-4000-8000-000000000001"
    And the REST document of GET "/api/apps/40000000-0000-4000-8000-000000000001/contents/50000000-0000-4000-8000-000000000001?draft=true" equals the remembered "starter" with "/Levels/0/LevelMeta/LetterGroup" set to 5
    And the REST response of GET "/api/apps/40000000-0000-4000-8000-000000000001/contents/50000000-0000-4000-8000-000000000001/versions" has 2 items
    And the public document of GET "/api/public/contents/50000000-0000-4000-8000-000000000001" has 1 at "/Levels/0/LevelMeta/LetterGroup"
    And the app should have logged 1 "mcp tool write" line for "app_contents_update" with "contentId" equal to "50000000-0000-4000-8000-000000000001" and ok true

  @tool:app_contents_update
  Scenario: A path change can set any JSON value, a list for instance
    Given an "edit" token owned by an "admin"
    And I remember the REST document of GET "/api/apps/40000000-0000-4000-8000-000000000001/contents/50000000-0000-4000-8000-000000000001" as "starter"
    When I call the tool "app_contents_update" with {"appId":"40000000-0000-4000-8000-000000000001","contentId":"50000000-0000-4000-8000-000000000001","path":"/FeedbackTexts","value":["Great!","Well done!","Amazing!"]}
    Then the result is not an error
    And the REST document of GET "/api/apps/40000000-0000-4000-8000-000000000001/contents/50000000-0000-4000-8000-000000000001?draft=true" equals the remembered "starter" with "/FeedbackTexts" set to ["Great!","Well done!","Amazing!"]

  @tool:app_contents_update
  Scenario: A value the schema refuses is refused with REST's message, and nothing is saved
    Given an "edit" token owned by a "user"
    And I remember the REST document of GET "/api/apps/40000000-0000-4000-8000-000000000001/contents/50000000-0000-4000-8000-000000000001" as "starter"
    When I call the tool "app_contents_update" with {"appId":"40000000-0000-4000-8000-000000000001","contentId":"50000000-0000-4000-8000-000000000001","path":"/Levels/0/LevelMeta/LetterGroup","value":-1}
    Then the result is an error "VALIDATION"
    And the error message should include "Content does not match the schema version 2.1.0 (revision 1, 1 problem)"
    And the error details should include "/Levels/0/LevelMeta/LetterGroup"
    And the REST response of GET "/api/apps/40000000-0000-4000-8000-000000000001/contents/50000000-0000-4000-8000-000000000001/versions" has 1 item
    And the REST document of GET "/api/apps/40000000-0000-4000-8000-000000000001/contents/50000000-0000-4000-8000-000000000001" equals the remembered "starter"
    And the app should have logged 1 "mcp tool write" line for "app_contents_update" with "contentId" equal to "50000000-0000-4000-8000-000000000001" and ok false

  @tool:app_contents_update
  Scenario: A path that names nothing is NOT_FOUND: a path change never adds
    Given an "edit" token owned by a "user"
    When I call the tool "app_contents_update" with {"appId":"40000000-0000-4000-8000-000000000001","contentId":"50000000-0000-4000-8000-000000000001","path":"/Levels/0/LevelMeta/Extra","value":1}
    Then the result is an error "NOT_FOUND"
    And the error message should include "No value at "/Levels/0/LevelMeta/Extra": the value at "/Levels/0/LevelMeta" has no key "Extra""
    And the error message should include "to add one, send the whole document as data"
    And the REST response of GET "/api/apps/40000000-0000-4000-8000-000000000001/contents/50000000-0000-4000-8000-000000000001/versions" has 1 item

  @tool:app_contents_update
  Scenario: A rename alone writes no version
    Given an "edit" token owned by a "user"
    When I call the tool "app_contents_update" with {"appId":"40000000-0000-4000-8000-000000000001","contentId":"50000000-0000-4000-8000-000000000001","name":"English – first levels"}
    Then the result is not an error
    And the result "name" equals "English – first levels"
    And the result "version.id" equals "70000000-0000-4000-8000-000000000001"
    And the REST response of GET "/api/apps/40000000-0000-4000-8000-000000000001/contents/50000000-0000-4000-8000-000000000001/versions" has 1 item

  @tool:app_contents_update
  Scenario Outline: Refusals of a change caught by the tool's input check: <case>
    Given an "edit" token owned by a "user"
    And I remember the REST document of GET "/api/apps/40000000-0000-4000-8000-000000000001/contents/50000000-0000-4000-8000-000000000001" as "starter"
    When I call the tool "app_contents_update" with <input>
    Then the result is an error "<code>"
    And the error details should include "<text>"
    And the REST response of GET "/api/apps/40000000-0000-4000-8000-000000000001/contents/50000000-0000-4000-8000-000000000001/versions" has 1 item

    Examples:
      | case                      | input                                                                                                                                                                                      | code       | text |
      | the root as path          | {"appId":"40000000-0000-4000-8000-000000000001","contentId":"50000000-0000-4000-8000-000000000001","path":"","value":{}}                                                                   | VALIDATION | would replace the whole document: send it as data instead |
      | path without value        | {"appId":"40000000-0000-4000-8000-000000000001","contentId":"50000000-0000-4000-8000-000000000001","path":"/title"}                                                                        | VALIDATION | value is needed with path |
      | value without path        | {"appId":"40000000-0000-4000-8000-000000000001","contentId":"50000000-0000-4000-8000-000000000001","value":"Hi"}                                                                           | VALIDATION | value needs path |
      | path and data             | {"appId":"40000000-0000-4000-8000-000000000001","contentId":"50000000-0000-4000-8000-000000000001","path":"/title","value":"Hi","data":{{starter}}}                                        | VALIDATION | Send data, or path and value, not both |
      | path and basedOnVersionId | {"appId":"40000000-0000-4000-8000-000000000001","contentId":"50000000-0000-4000-8000-000000000001","path":"/title","value":"Hi","basedOnVersionId":"70000000-0000-4000-8000-000000000001"} | VALIDATION | basedOnVersionId goes with data only |
      | a revision alone          | {"appId":"40000000-0000-4000-8000-000000000001","contentId":"50000000-0000-4000-8000-000000000001","schemaRevision":1}                                                                     | VALIDATION | schemaRevision and basedOnVersionId need data |
      | not a pointer             | {"appId":"40000000-0000-4000-8000-000000000001","contentId":"50000000-0000-4000-8000-000000000001","path":"title","value":"Hi"}                                                            | VALIDATION | path must be a JSON pointer |
      | REST's langCode           | {"appId":"40000000-0000-4000-8000-000000000001","contentId":"50000000-0000-4000-8000-000000000001","langCode":"fr"}                                                                        | VALIDATION | langCode |

  @tool:app_contents_update
  Scenario Outline: Refusals of a change the service answers: <case>
    Given an "edit" token owned by a "user"
    And I remember the REST document of GET "/api/apps/40000000-0000-4000-8000-000000000001/contents/50000000-0000-4000-8000-000000000001" as "starter"
    When I call the tool "app_contents_update" with <input>
    Then the result is an error "<code>"
    And the error message should include "<text>"
    And the REST response of GET "/api/apps/40000000-0000-4000-8000-000000000001/contents/50000000-0000-4000-8000-000000000001/versions" has 1 item

    Examples:
      | case                      | input                                                                                                                                                                            | code       | text |
      | another language          | {"appId":"40000000-0000-4000-8000-000000000001","contentId":"50000000-0000-4000-8000-000000000001","language":"fr"}                                                              | FORBIDDEN  | Moving a document to another language changes what the games are served at once |
      | unknown base version      | {"appId":"40000000-0000-4000-8000-000000000001","contentId":"50000000-0000-4000-8000-000000000001","data":{{starter}},"basedOnVersionId":"70000000-0000-4000-8000-000000000099"} | VALIDATION | is not a version of this content. Call app_contents_get |
      | no version for revision 2 | {"appId":"40000000-0000-4000-8000-000000000001","contentId":"50000000-0000-4000-8000-000000000001","path":"/title","value":"Hi","schemaRevision":2}                              | NOT_FOUND  | has no version for schema revision 2. Call app_contents_list |
      | unknown document          | {"appId":"40000000-0000-4000-8000-000000000001","contentId":"50000000-0000-4000-8000-000000000099","name":"X"}                                                                   | NOT_FOUND  | Call app_contents_list |

  # QA 3: with a second schema revision saved (not active), a revision named in a call is the one written, and the
  # game is still served the active one.
  @tool:app_contents_prepare_version @tool:app_contents_update @tool:app_contents_get
  Scenario: A document prepared for revision 2 and saved for it gets a draft for revision 2 that later path changes build on, and the game is still served revision 1
    Given an admin saves FTM's schema with a new title at "2.2.0" as revision 2
    And an "edit" token owned by a "user"
    And I remember the REST document of GET "/api/apps/40000000-0000-4000-8000-000000000001/contents/50000000-0000-4000-8000-000000000001" with "/title" set to "Feed the Monster (revision 2)" as "next"
    When I call the tool "app_contents_prepare_version" with {"appId":"40000000-0000-4000-8000-000000000001","contentId":"50000000-0000-4000-8000-000000000001","schemaRevision":2}
    Then the result "ok" equals true
    And the result "schemaRevision" equals 2
    When I call the tool "app_contents_update" with {"appId":"40000000-0000-4000-8000-000000000001","contentId":"50000000-0000-4000-8000-000000000001","data":{{next}},"schemaRevision":2}
    Then the result is not an error
    And the result "version.schemaRevision" equals 2
    And the result "version.served" equals false
    And the result "schemaRevision" equals 1
    And the REST response of GET "/api/apps/40000000-0000-4000-8000-000000000001/contents/50000000-0000-4000-8000-000000000001/versions" has 2 items
    And the public document of GET "/api/public/contents/50000000-0000-4000-8000-000000000001" has "Feed the Monster" at "/title"
    When I call the tool "app_contents_update" with {"appId":"40000000-0000-4000-8000-000000000001","contentId":"50000000-0000-4000-8000-000000000001","path":"/title","value":"Feed the Monster (revision 2, changed)","schemaRevision":2}
    Then the result "version.schemaRevision" equals 2
    And the result "version.served" equals false
    When I call the tool "app_contents_get" with {"appId":"40000000-0000-4000-8000-000000000001","contentId":"50000000-0000-4000-8000-000000000001","schemaRevision":2,"draft":true,"path":"/title"}
    Then the result "data" equals "Feed the Monster (revision 2, changed)"
    And the result "version.draftStatus" equals "pending"
    And the public document of GET "/api/public/contents/50000000-0000-4000-8000-000000000001" has "Feed the Monster" at "/title"

  @tool:app_contents_resolve
  Scenario: Re-resolving for a revision the document has no version for is a CONFLICT that points to prepare
    Given an admin saves FTM's schema with a new title at "2.2.0" as revision 2
    And an "edit" token owned by a "user"
    When I call the tool "app_contents_resolve" with {"appId":"40000000-0000-4000-8000-000000000001","contentId":"50000000-0000-4000-8000-000000000001","schemaRevision":2}
    Then the result is an error "CONFLICT"
    And the error message should include "has no version for schema revision 2"
    And the error message should include "Call app_contents_prepare_version for that revision, then app_contents_update with its data and that schemaRevision"
    And the error message should not include "dry run"

  @tool:app_contents_update
  Scenario: A path change for a revision the document has no version for yet is NOT_FOUND and points to prepare
    Given an admin saves FTM's schema with a new title at "2.2.0" as revision 2
    And an "edit" token owned by a "user"
    When I call the tool "app_contents_update" with {"appId":"40000000-0000-4000-8000-000000000001","contentId":"50000000-0000-4000-8000-000000000001","path":"/title","value":"X","schemaRevision":2}
    Then the result is an error "NOT_FOUND"
    And the error message should include "has no version for schema revision 2"
    And the error message should include "call app_contents_prepare_version for it, then app_contents_update with its data and that schemaRevision"
    And the REST response of GET "/api/apps/40000000-0000-4000-8000-000000000001/contents/50000000-0000-4000-8000-000000000001/versions" has 1 item

  @tool:app_contents_delete
  Scenario: Deleting a proposed document (a token created it, nobody accepted it) removes it; a second delete is NOT_FOUND (Git Issue #120)
    Given an "edit" token owned by a "user"
    And I remember the REST document of GET "/api/apps/40000000-0000-4000-8000-000000000001/contents/50000000-0000-4000-8000-000000000001" as "starter"
    And I call the tool "app_contents_create" with {"appId":"40000000-0000-4000-8000-000000000001","name":"English – to delete","language":"en","data":{{starter}}}
    And I remember the result field "id" as "doomed"
    When I call the tool "app_contents_delete" with {"appId":"40000000-0000-4000-8000-000000000001","contentId":"{{doomed}}"}
    Then the result equals {"appId":"40000000-0000-4000-8000-000000000001","contentId":"{{doomed}}","deleted":true}
    And the REST status of GET "/api/apps/40000000-0000-4000-8000-000000000001/contents/{{doomed}}" is 404
    And the REST status of GET "/api/public/contents/{{doomed}}" is 404
    And the app should have logged 1 "mcp tool write" line for "app_contents_delete" with "contentId" equal to "{{doomed}}" and ok true
    When I call the tool "app_contents_delete" with {"appId":"40000000-0000-4000-8000-000000000001","contentId":"{{doomed}}"}
    Then the result is an error "NOT_FOUND"
    And the error message should include "Call app_contents_list"

  @tool:app_contents_delete
  Scenario: The delete tool is annotated destructive by hand, since its name slips past the registry's check (PIN P6)
    Given an "edit" token owned by a "user"
    When I list the tools
    Then the listed tool "app_contents_delete" should be annotated destructive
    And the listed tool "app_contents_delete" description should include "there is no undo"

  @tool:app_contents_prepare_version
  Scenario: Preparing a version copies the shown version and checks it, storing nothing
    Given an "edit" token owned by a "user"
    When I call the tool "app_contents_prepare_version" with {"appId":"40000000-0000-4000-8000-000000000001","contentId":"50000000-0000-4000-8000-000000000001","schemaRevision":1}
    Then the result is not an error
    And the result "ok" equals true
    And the result "issues" has 0 items
    And the result "basedOnVersionId" equals "70000000-0000-4000-8000-000000000001"
    And the result "truncated" equals false
    And the slice "" of the REST document of GET "/api/apps/40000000-0000-4000-8000-000000000001/contents/50000000-0000-4000-8000-000000000001" equals the result "data"
    And the REST response of GET "/api/apps/40000000-0000-4000-8000-000000000001/contents/50000000-0000-4000-8000-000000000001/versions" has 1 item
    And the app should have logged 1 "mcp tool write" line for "app_contents_prepare_version" with "contentId" equal to "50000000-0000-4000-8000-000000000001" and ok true

  @tool:app_contents_prepare_version
  Scenario: A prepared copy above the limit is read part by part with the same tool
    Given the app is rebuilt with {"mcp":{"enabled":true,"rateMax":120,"writeRateMax":30,"maxResultBytes":2000}}
    And an "edit" token owned by a "user"
    When I call the tool "app_contents_prepare_version" with {"appId":"40000000-0000-4000-8000-000000000001","contentId":"50000000-0000-4000-8000-000000000001","schemaRevision":1}
    Then the result "truncated" equals true
    And the result has no "data"
    And the result "hint" contains "Call app_contents_prepare_version again with path set to one of the outline's paths"
    When I call the tool "app_contents_prepare_version" with {"appId":"40000000-0000-4000-8000-000000000001","contentId":"50000000-0000-4000-8000-000000000001","schemaRevision":1,"path":"/Levels/2"}
    Then the result "truncated" equals false
    And the slice "/Levels/2" of the REST document of GET "/api/apps/40000000-0000-4000-8000-000000000001/contents/50000000-0000-4000-8000-000000000001" equals the result "data"

  @tool:app_contents_prepare_version
  Scenario Outline: Refusals of a prepare: <case>
    Given an "edit" token owned by a "user"
    When I call the tool "app_contents_prepare_version" with <input>
    Then the result is an error "<code>"
    And the error message should include "<message>"

    Examples:
      | case                 | input                                                                                                                                                         | code       | message                                    |
      | unknown revision     | {"appId":"40000000-0000-4000-8000-000000000001","contentId":"50000000-0000-4000-8000-000000000001","schemaRevision":2}                                       | VALIDATION | has no schema revision 2                   |
      | unknown version      | {"appId":"40000000-0000-4000-8000-000000000001","contentId":"50000000-0000-4000-8000-000000000001","schemaRevision":1,"fromVersionId":"70000000-0000-4000-8000-000000000099"} | VALIDATION | is not a version of this content |
      | no revision          | {"appId":"40000000-0000-4000-8000-000000000001","contentId":"50000000-0000-4000-8000-000000000001"}                                                          | VALIDATION | does not match the tool schema             |
      | unknown document     | {"appId":"40000000-0000-4000-8000-000000000001","contentId":"50000000-0000-4000-8000-000000000099","schemaRevision":1}                                       | NOT_FOUND  | Call app_contents_list                     |
      | a path to nothing    | {"appId":"40000000-0000-4000-8000-000000000001","contentId":"50000000-0000-4000-8000-000000000001","schemaRevision":1,"path":"/Levels/9"}                   | NOT_FOUND  | Call app_contents_prepare_version with a shorter path |

  @tool:app_contents_resolve
  Scenario: Re-resolving writes a new version of the live one
    Given an "edit" token owned by a "user"
    When I call the tool "app_contents_resolve" with {"appId":"40000000-0000-4000-8000-000000000001","contentId":"50000000-0000-4000-8000-000000000001"}
    Then the result is not an error
    And the result has no "data"
    And the result "version.source" equals "re-resolve"
    And the result "version.basedOnVersionId" equals "70000000-0000-4000-8000-000000000001"
    And the REST response of GET "/api/apps/40000000-0000-4000-8000-000000000001/contents/50000000-0000-4000-8000-000000000001/versions" has 2 items
    And the app should have logged 1 "mcp tool write" line for "app_contents_resolve" with "contentId" equal to "50000000-0000-4000-8000-000000000001" and ok true

  @tool:app_contents_resolve
  Scenario Outline: Refusals of a re-resolve: <case>
    Given an "edit" token owned by a "user"
    When I call the tool "app_contents_resolve" with <input>
    Then the result is an error "<code>"
    And the error message should include "<message>"

    Examples:
      | case             | input                                                                                                                       | code       | message                  |
      | unknown revision | {"appId":"40000000-0000-4000-8000-000000000001","contentId":"50000000-0000-4000-8000-000000000001","schemaRevision":2}     | VALIDATION | has no schema revision 2 |
      | unknown document | {"appId":"40000000-0000-4000-8000-000000000001","contentId":"50000000-0000-4000-8000-000000000099"}                        | NOT_FOUND  | Call app_contents_list   |

  @tool:apps_list @tool:apps_get_schema @tool:app_contents_list @tool:app_contents_get
  Scenario Outline: An upload token lists the four gameplay data reads and not <write>
    Given an "upload" token owned by an "admin"
    When I list the tools
    Then the listed tools should include "apps_list,apps_get_schema,app_contents_list,app_contents_get"
    And the listed tools should not include "<write>"

    Examples:
      | write                        |
      | app_contents_create          |
      | app_contents_update          |
      | app_contents_delete          |
      | app_contents_prepare_version |
      | app_contents_resolve         |

  @tool:app_contents_create @tool:app_contents_update @tool:app_contents_delete @tool:app_contents_prepare_version @tool:app_contents_resolve
  Scenario Outline: The edit tools need an edit token whose owner is an editor: <tool> is refused to a <permission> token of a <owner>
    Given an "<permission>" token owned by a "<owner>"
    When I call the tool "<tool>" with {"appId":"40000000-0000-4000-8000-000000000001","contentId":"50000000-0000-4000-8000-000000000001"}
    Then the result is an error "FORBIDDEN"

    Examples:
      | permission | owner       | tool                         |
      | upload     | admin       | app_contents_create          |
      | upload     | user        | app_contents_update          |
      | upload     | admin       | app_contents_delete          |
      | upload     | user        | app_contents_prepare_version |
      | upload     | user        | app_contents_resolve         |
      | edit       | contributor | app_contents_create          |
      | edit       | contributor | app_contents_update          |
      | edit       | contributor | app_contents_delete          |
      | edit       | contributor | app_contents_prepare_version |
      | edit       | contributor | app_contents_resolve         |

  @tool:app_contents_create @tool:app_contents_update @tool:app_contents_resolve @tool:app_contents_prepare_version
  Scenario Outline: The write tools are not read-only or destructive, and say what a write does
    Given an "edit" token owned by a "user"
    When I list the tools
    Then the listed tool "<tool>" should not be annotated read-only
    And the listed tool "<tool>" should not be annotated destructive
    And the listed tool "<tool>" description should include "<text>"

    Examples:
      | tool                         | text                                                                   |
      | app_contents_create          | The new version is a pending draft                                     |
      | app_contents_update          | The new version is a pending draft                                     |
      | app_contents_update          | moving the document to another language is refused with FORBIDDEN      |
      | app_contents_update          | the later of two edits wins                                            |
      | app_contents_resolve         | no tool can accept one                                                 |
      | app_contents_prepare_version | it stores nothing                                                      |

  @tool:app_contents_copy_to_language
  Scenario: An editor's edit token creates another language's version of a document, as a draft the game is not served (Git Issue #55)
    Given an "edit" token owned by a "user"
    When I call the tool "app_contents_copy_to_language" with {"appId":"40000000-0000-4000-8000-000000000001","contentId":"50000000-0000-4000-8000-000000000001","language":"fr"}
    Then the result is not an error
    And the result "ready" equals true
    And the result "missing" equals []
    And the result "content.langCode" equals "fr"
    And the result "content.proposed" equals true
    And the result "content.version.draftStatus" equals "pending"
    And the result "content.version.source" equals "generated"
    And the result has no "content.data"
    And I remember the result field "content.id" as "french"
    And the REST status of GET "/api/apps/40000000-0000-4000-8000-000000000001/contents/{{french}}?draft=true" is 200
    And the REST status of GET "/api/apps/40000000-0000-4000-8000-000000000001/contents/{{french}}" is 404
    And I remember the result field "content.version.id" as "draft"
    And the audit log should hold one change "app_contents_copy_to_language" whose records include "50000000-0000-4000-8000-000000000001", "{{french}}", "{{draft}}"

  @tool:app_contents_copy_to_language
  Scenario: A dry run of another language's version stores nothing and leaves no audit entry (Git Issue #118)
    Given an "edit" token owned by a "user"
    When I call the tool "app_contents_copy_to_language" with {"appId":"40000000-0000-4000-8000-000000000001","contentId":"50000000-0000-4000-8000-000000000001","language":"fr","dryRun":true}
    Then the result is not an error
    And the result "dryRun" equals true
    And the result "content" equals null
    And the audit log should hold no change "app_contents_copy_to_language"
