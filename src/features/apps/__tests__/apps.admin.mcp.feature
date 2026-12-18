Feature: Admin tools for schema apps and their schema versions (Git Issue #113)
  An `edit` token whose owner is an admin can do through MCP what REST keeps to admins: register, change and delete a
  schema app, and check, import, save and activate its schema versions. The tools call the services the `/api/apps`
  routes use, so every rule is REST's; a user's or a contributor's token neither sees nor can call them, and REST still
  refuses every bearer token on its admin-only routes. The seed: Feed The Monster
  (40000000-0000-4000-8000-000000000001, schema revision 1, not linked to an engine) with one document; the engines
  "ftm" and "crwp".

  @tool:apps_create
  Scenario: An admin's edit token registers an app linked to an engine, as POST /api/apps does
    Given an "edit" token owned by an "admin"
    When I call the tool "apps_create" with {"name":"Letter Trace","url":"https://games.example.org/letter-trace","engineSlug":"crwp"}
    Then the result is not an error
    And the result "name" equals "Letter Trace"
    And the result "engineSlug" equals "crwp"
    And the result "schemaRevision" equals null
    And the result "contentCount" equals 0
    And I remember the result field "id" as "app"
    And the result equals the REST response of GET "/api/apps/{{app}}"
    And the app should have logged 1 "mcp tool write" line for "apps_create" with "appId" equal to "{{app}}" and ok true

  @tool:apps_create
  Scenario: An app created with a definition gets it as its first, active schema version
    Given an "edit" token owned by an "admin"
    And I remember FTM's schema definition as "definition"
    When I call the tool "apps_create" with {"name":"FTM copy","url":"https://games.example.org/ftm-copy","definition":{{definition}}}
    Then the result is not an error
    And the result "schemaRevision" equals 1
    And the result "latestSchemaRevision" equals 1
    And I remember the result field "id" as "app"
    And the result equals the REST response of GET "/api/apps/{{app}}"

  @tool:apps_create
  Scenario: A name already in use is a CONFLICT with REST's message, and nothing is created
    Given an "edit" token owned by an "admin"
    When I call the tool "apps_create" with {"name":"Feed The Monster","url":"https://games.example.org/other"}
    Then the result is an error "CONFLICT"
    And the error message should include "An app named"
    And the error message should include "Feed The Monster"
    And the REST answer to POST "/api/apps" with {"name":"Feed The Monster","url":"https://games.example.org/other"} is a 409 with the error's message and details
    And the REST response of GET "/api/apps" has 1 item

  @tool:apps_create
  Scenario: An unknown engine is refused as REST refuses it
    Given an "edit" token owned by an "admin"
    When I call the tool "apps_create" with {"name":"Nowhere","url":"https://games.example.org/nowhere","engineSlug":"no-such-engine"}
    Then the result is an error "VALIDATION"
    And the REST answer to POST "/api/apps" with {"name":"Nowhere","url":"https://games.example.org/nowhere","engineSlug":"no-such-engine"} is a 400 with the error's message and details

  @tool:apps_create
  Scenario: A URL REST refuses is refused with REST's message
    Given an "edit" token owned by an "admin"
    When I call the tool "apps_create" with {"name":"Bad URL","url":"ftp://games.example.org/x"}
    Then the result is an error "VALIDATION"
    And the error details should include "URL must be an absolute http or https URL"

  @tool:apps_create
  Scenario: A user's edit token is refused, as REST refuses the same token, and nothing is created
    Given an "edit" token owned by a "user"
    When I call the tool "apps_create" with {"name":"Letter Trace","url":"https://games.example.org/letter-trace"}
    Then the result is an error "FORBIDDEN"
    And the same token is answered 403 by REST POST "/api/apps" with {"name":"Letter Trace","url":"https://games.example.org/letter-trace"}
    And the REST response of GET "/api/apps" has 1 item

  @tool:apps_create
  Scenario: REST keeps refusing an admin's edit token on its admin-only routes
    Given an "edit" token owned by an "admin"
    Then the same token is answered 403 by REST POST "/api/apps" with {"name":"Letter Trace","url":"https://games.example.org/letter-trace"}
    When I call the tool "apps_create" with {"name":"Letter Trace","url":"https://games.example.org/letter-trace"}
    Then the result is not an error

  @tool:apps_update
  Scenario: An admin's edit token renames an app and links it to an engine, then unlinks it, as PATCH /api/apps/:id does
    Given an "edit" token owned by an "admin"
    When I call the tool "apps_update" with {"appId":"40000000-0000-4000-8000-000000000001","name":"Feed The Monster (MCP)","engineSlug":"ftm"}
    Then the result is not an error
    And the result "name" equals "Feed The Monster (MCP)"
    And the result "engineSlug" equals "ftm"
    And the result equals the REST response of GET "/api/apps/40000000-0000-4000-8000-000000000001"
    When I call the tool "apps_update" with {"appId":"40000000-0000-4000-8000-000000000001","engineSlug":null}
    Then the result "engineSlug" equals null
    And the result "name" equals "Feed The Monster (MCP)"
    And the app should have logged 2 "mcp tool write" lines for "apps_update" with "appId" equal to "40000000-0000-4000-8000-000000000001" and ok true

  @tool:apps_update
  Scenario: An engine already linked to another app is a CONFLICT naming that app
    Given an "edit" token owned by an "admin"
    When I call the tool "apps_update" with {"appId":"40000000-0000-4000-8000-000000000001","engineSlug":"ftm"}
    Then the result is not an error
    When I call the tool "apps_create" with {"name":"Second FTM","url":"https://games.example.org/ftm-2","engineSlug":"ftm"}
    Then the result is an error "CONFLICT"
    And the error message should include "is already linked to the app"
    And the error details should include "40000000-0000-4000-8000-000000000001"

  @tool:apps_update
  Scenario: An unknown app is NOT_FOUND, pointing to apps_list
    Given an "edit" token owned by an "admin"
    When I call the tool "apps_update" with {"appId":"40000000-0000-4000-8000-0000000000ff","name":"Nobody"}
    Then the result is an error "NOT_FOUND"
    And the error message should include "apps_list"

  @tool:apps_delete
  Scenario: An app without documents is deleted, as DELETE /api/apps/:id does
    Given an "edit" token owned by an "admin"
    When I call the tool "apps_create" with {"name":"Short-lived","url":"https://games.example.org/short"}
    And I remember the result field "id" as "app"
    And I call the tool "apps_delete" with {"appId":"{{app}}"}
    Then the result equals {"appId":"{{app}}","deleted":true}
    And the REST status of GET "/api/apps/{{app}}" is 404
    And the app should have logged 1 "mcp tool write" line for "apps_delete" with "appId" equal to "{{app}}" and ok true

  @tool:apps_delete
  Scenario: An app that still has documents is a CONFLICT and stays
    Given an "edit" token owned by an "admin"
    When I call the tool "apps_delete" with {"appId":"40000000-0000-4000-8000-000000000001"}
    Then the result is an error "CONFLICT"
    And the error message should include "still has contents"
    And the REST status of GET "/api/apps/40000000-0000-4000-8000-000000000001" is 200

  @tool:apps_delete
  Scenario: The delete tool is listed as destructive, to an admin's edit token only
    Given an "edit" token owned by an "admin"
    When I list the tools
    Then the listed tool "apps_delete" should be annotated destructive
    And the listed tools should include "apps_create,apps_update,apps_delete"
    Given an "edit" token owned by a "user"
    When I list the tools
    Then the listed tools should not include "apps_create"

  @tool:apps_check_schema
  Scenario: A definition is checked as POST /api/apps/:id/schema/check checks it, and nothing is stored
    Given an "edit" token owned by an "admin"
    And I remember FTM's schema definition with the title "Feed The Monster (checked)" at "2.2.0" as "definition"
    When I call the tool "apps_check_schema" with {"appId":"40000000-0000-4000-8000-000000000001","definition":{{definition}}}
    Then the result is not an error
    And the result "ok" equals true
    And the result equals the REST response of POST "/api/apps/40000000-0000-4000-8000-000000000001/schema/check" with {"definition":{{definition}}}
    And the REST response of GET "/api/apps/40000000-0000-4000-8000-000000000001/schema/versions" has 1 item
    And the app should have logged 1 "mcp tool write" line for "apps_check_schema" with "appId" equal to "40000000-0000-4000-8000-000000000001" and ok true

  @tool:apps_check_schema
  Scenario: A definition REST's schema refuses is refused before the check runs
    Given an "edit" token owned by an "admin"
    When I call the tool "apps_check_schema" with {"appId":"40000000-0000-4000-8000-000000000001","definition":{"format":"something-else"}}
    Then the result is an error "VALIDATION"

  @tool:apps_import_schema
  Scenario: An uploaded JSON Schema is imported as POST /api/apps/:id/schema/import imports it, and nothing is stored
    Given an "edit" token owned by an "admin"
    And I remember FTM's JSON Schema as "schema"
    When I call the tool "apps_import_schema" with {"appId":"40000000-0000-4000-8000-000000000001","from":"upload","schema":{{schema}}}
    Then the result is not an error
    And the result "source" equals "import-upload"
    And the result equals the REST response of POST "/api/apps/40000000-0000-4000-8000-000000000001/schema/import" with {"from":"upload","schema":{{schema}}}
    And the REST response of GET "/api/apps/40000000-0000-4000-8000-000000000001/schema/versions" has 1 item

  @tool:apps_import_schema
  Scenario: A schema is imported from the app's own URL, fetched once, as REST does
    Given an "edit" token owned by an "admin"
    And "http://localhost:5720/content-schema.json" serves FTM's JSON Schema
    When I call the tool "apps_import_schema" with {"appId":"40000000-0000-4000-8000-000000000001","from":"app-url"}
    Then the result is not an error
    And the result "source" equals "import-app-url"
    And the result "sourceUrl" equals "http://localhost:5720/content-schema.json"

  @tool:apps_import_schema
  Scenario: A schema the app's URL does not serve is VALIDATION with REST's message and details
    Given an "edit" token owned by an "admin"
    When I call the tool "apps_import_schema" with {"appId":"40000000-0000-4000-8000-000000000001","from":"app-url"}
    Then the result is an error "VALIDATION"
    And the REST answer to POST "/api/apps/40000000-0000-4000-8000-000000000001/schema/import" with {"from":"app-url"} is a 422 with the error's message and details

  @tool:apps_import_schema
  Scenario: An uploaded schema larger than REST's 5 MB body limit is refused before the service is called
    Given an "edit" token owned by an "admin"
    And I remember a JSON Schema of 5300000 bytes as "big"
    When I call the tool "apps_import_schema" with {"appId":"40000000-0000-4000-8000-000000000001","from":"upload","schema":{{big}}}
    Then the result is an error "VALIDATION"
    And the error details should include "the most REST's /api/apps takes"

  @tool:apps_save_schema_version
  Scenario: A changed definition is saved as the next, inactive version; the same one again saves nothing
    Given an "edit" token owned by an "admin"
    And I remember FTM's schema definition with the title "Feed The Monster (saved)" at "2.2.0" as "definition"
    When I call the tool "apps_save_schema_version" with {"appId":"40000000-0000-4000-8000-000000000001","definition":{{definition}},"baseRevision":1}
    Then the result is not an error
    And the result "created" equals true
    And the result "revision" equals 2
    And the result "active" equals false
    And apart from "created", the result matches the REST response of GET "/api/apps/40000000-0000-4000-8000-000000000001/schema/versions/2"
    When I call the tool "apps_save_schema_version" with {"appId":"40000000-0000-4000-8000-000000000001","definition":{{definition}},"baseRevision":2}
    Then the result "created" equals false
    And the result "revision" equals 2
    And the REST response of GET "/api/apps/40000000-0000-4000-8000-000000000001/schema/versions" has 2 items
    And the app should have logged 2 "mcp tool write" lines for "apps_save_schema_version" with "appId" equal to "40000000-0000-4000-8000-000000000001" and ok true

  @tool:apps_save_schema_version
  Scenario: A save from a revision that is no longer the latest is a CONFLICT with REST's message and details
    Given an "edit" token owned by an "admin"
    And an admin saves FTM's schema with a new title at "2.2.0" as revision 2
    And I remember FTM's schema definition with the title "Feed The Monster (late)" at "2.3.0" as "definition"
    When I call the tool "apps_save_schema_version" with {"appId":"40000000-0000-4000-8000-000000000001","definition":{{definition}},"baseRevision":1}
    Then the result is an error "CONFLICT"
    And the REST answer to POST "/api/apps/40000000-0000-4000-8000-000000000001/schema/versions" with {"definition":{{definition}},"baseRevision":1} is a 409 with the error's message and details

  @tool:apps_save_schema_version
  Scenario: A definition that fails the check is VALIDATION with REST's message and details, and nothing is saved
    Given an "edit" token owned by an "admin"
    And I remember FTM's schema definition with its first root field twice as "definition"
    When I call the tool "apps_save_schema_version" with {"appId":"40000000-0000-4000-8000-000000000001","definition":{{definition}},"baseRevision":1}
    Then the result is an error "VALIDATION"
    And the REST answer to POST "/api/apps/40000000-0000-4000-8000-000000000001/schema/versions" with {"definition":{{definition}},"baseRevision":1} is a 422 with the error's message and details
    And the REST response of GET "/api/apps/40000000-0000-4000-8000-000000000001/schema/versions" has 1 item

  @tool:apps_activate_schema_version
  Scenario: A version every document has a version for is activated, as REST activates it
    Given an "edit" token owned by an "admin"
    And I remember FTM's schema definition as "first"
    And I remember FTM's schema definition with the title "Second" at "2.2.0" as "second"
    When I call the tool "apps_create" with {"name":"Empty game","url":"https://games.example.org/empty","definition":{{first}}}
    And I remember the result field "id" as "app"
    And I call the tool "apps_save_schema_version" with {"appId":"{{app}}","definition":{{second}},"baseRevision":1}
    And I call the tool "apps_activate_schema_version" with {"appId":"{{app}}","revision":2}
    Then the result is not an error
    And the result "active" equals true
    And the result equals the REST response of GET "/api/apps/{{app}}/schema/versions/2"
    And the REST response of GET "/api/apps/{{app}}/schema/activations" has 2 items
    And the app should have logged 1 "mcp tool write" line for "apps_activate_schema_version" with "appId" equal to "{{app}}" and ok true

  @tool:apps_activate_schema_version
  Scenario: A version a document lacks is a CONFLICT listing it, and the active version stays
    Given an "edit" token owned by an "admin"
    And an admin saves FTM's schema with a new title at "2.2.0" as revision 2
    When I call the tool "apps_activate_schema_version" with {"appId":"40000000-0000-4000-8000-000000000001","revision":2}
    Then the result is an error "CONFLICT"
    And the error details should include "50000000-0000-4000-8000-000000000001"
    And the REST answer to POST "/api/apps/40000000-0000-4000-8000-000000000001/schema/versions/2/activate" with {} is a 409 with the error's message and details
    And the REST response of GET "/api/apps/40000000-0000-4000-8000-000000000001" has "schemaRevision" equal to 1

  @tool:apps_activate_schema_version
  Scenario: The activate tool is listed as destructive, as it changes what the apps are served at once, and as idempotent
    Given an "edit" token owned by an "admin"
    When I list the tools
    Then the listed tool "apps_activate_schema_version" should be annotated destructive
    And the listed tool "apps_activate_schema_version" should be annotated idempotent

  @tool:apps_activate_schema_version
  Scenario: The active version again answers it and records nothing; an unknown revision is NOT_FOUND
    Given an "edit" token owned by an "admin"
    When I call the tool "apps_activate_schema_version" with {"appId":"40000000-0000-4000-8000-000000000001","revision":1}
    Then the result "active" equals true
    And the result "revision" equals 1
    And the REST response of GET "/api/apps/40000000-0000-4000-8000-000000000001/schema/activations" has 1 item
    When I call the tool "apps_activate_schema_version" with {"appId":"40000000-0000-4000-8000-000000000001","revision":9}
    Then the result is an error "NOT_FOUND"

  @tool:apps_activate_schema_version
  Scenario: An unknown revision of a real app points to the app's latestSchemaRevision, not to the app ids
    Given an "edit" token owned by an "admin"
    When I call the tool "apps_activate_schema_version" with {"appId":"40000000-0000-4000-8000-000000000001","revision":9}
    Then the result is an error "NOT_FOUND"
    And the error message should include "has no schema revision 9"
    And the error message should include "latestSchemaRevision"
    And the error message should not include "for the schema app ids"
    When I call the tool "apps_activate_schema_version" with {"appId":"40000000-0000-4000-8000-0000000000ff","revision":1}
    Then the result is an error "NOT_FOUND"
    And the error message should include "Call apps_list for the schema app ids"
    And the error message should not include "latestSchemaRevision"
