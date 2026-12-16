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
