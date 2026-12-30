Feature: The tool catalogue and the scenarios cover every registered tool

  Scenario: Every tool registered in the app has a catalogue entry and a tagged scenario, and the reverse
    Given the app is built with its real tool modules
    When the catalogue and the tagged scenarios are checked
    Then there should be no problems

  Scenario: The catalogue counts the tools with the review flow on and off, and names those only it has (Git Issue #62)
    Given the app is built with its real tool modules
    And it is built again with the review flow switched off
    Then only the tools "review_assignments_create,review_assignments_get,review_assignments_list" should be missing
    And the catalogue should give both numbers of tools

  Scenario: A tool without a catalogue entry fails the check
    Given a fixture tool "fx_read" that requires "read"
    And a fixture catalogue without it
    And a fixture scenario tagged "@tool:fx_read"
    When the fixture is checked
    Then the problems should include "fx_read: no entry in docs/mcp-tools.md"

  Scenario: A tool without a tagged scenario fails the check
    Given a fixture tool "fx_read" that requires "read"
    And a fixture catalogue entry for "fx_read" that requires "read" with matching annotations
    And a fixture scenario tagged "@tool:other_tool"
    When the fixture is checked
    Then the problems should include "fx_read: no scenario tagged @tool:fx_read"

  Scenario: A catalogue entry whose requires or annotations differ fails the check
    Given a fixture tool "fx_edit" that requires "edit"
    And a fixture catalogue entry for "fx_edit" that requires "read" with the annotations of a read tool
    And a fixture scenario tagged "@tool:fx_edit"
    When the fixture is checked
    Then the problems should include "fx_edit: catalogue requires read, tool requires edit"
    And the problems should include "fx_edit: catalogue annotations"

  Scenario: A catalogue entry without a registered tool fails the check
    Given no fixture tools
    And a fixture catalogue entry for "ghost_tool" that requires "read" with matching annotations
    When the fixture is checked
    Then the problems should include "ghost_tool: catalogue entry without a registered tool"

  Scenario: A matching tool, entry and scenario pass
    Given a fixture tool "fx_read" that requires "read"
    And a fixture catalogue entry for "fx_read" that requires "read" with matching annotations
    And a fixture scenario tagged "@tool:fx_read"
    When the fixture is checked
    Then there should be no problems

  # Manifest v2 has no promote or demote: the newest pack version goes live on the next Publish, and CLT-223 removes
  # the old routes. Publish needs a signed-in person (CLT-182), and packs are uploaded through REST, not a tool (D18).
  Scenario: No registered tool promotes, demotes, publishes or uploads a pack (CLT-159)
    Given the app is built with its real tool modules
    Then the registered tool names containing any of "promot,demot,publish,upload" should be ""
    And the registered write tools whose names start with any of "revisions_,publishing_,v2_publish_" should be ""

  # App and schema management (create, update or delete an app; save, activate, check or import a schema) is
  # admin-only on REST. Through MCP only the admin tools do it, for an admin's edit token (Git Issue #113); the editors'
  # apps tools write nothing but documents (CLT-158), and the deprecated schema reload has no tool.
  # apps.tools.guard.service.feature checks the services the editors' tools call.
  Scenario: Schema apps and their schemas are managed only by admin tools (CLT-158, Git Issue #113)
    Given the app is built with its real tool modules
    Then the registered write tools whose names start with any of "apps_" should be "apps_check_schema,apps_create,apps_delete,apps_import_schema,apps_save_schema_version,apps_update"
    And the registered tools that require "admin" and whose names start with any of "apps_" should be "apps_check_schema,apps_create,apps_delete,apps_import_schema,apps_save_schema_version,apps_update"
    And the registered tool names containing any of "reload" should be ""
    And the registered write tools whose names start with any of "app_contents_" should be "app_contents_copy_to_language,app_contents_create,app_contents_delete,app_contents_prepare_version,app_contents_resolve,app_contents_update"

  # A language's app list changes only through these four writes, and none publishes, rolls back or touches a pack
  # version: a change reaches learners at the next Publish, which a person starts (CLT-236, AC9).
  Scenario: The language app tools write only the app list (CLT-236)
    Given the app is built with its real tool modules
    Then the registered write tools whose names start with any of "language_apps_" should be "language_apps_reset,language_apps_set_order,language_apps_set_state,language_apps_set_title"

  Scenario: The guard names a tool that would promote
    Given a fixture tool "content_items_promote" that requires "edit"
    Then the registered tool names containing any of "promot,demot,publish,upload" should be "content_items_promote"

  # In Manifest v2 a Publish is POST /api/revisions, so a write tool of the revisions or publishing features would
  # publish whatever its name says (QA, CLT-159 T007). Their read tools are allowed.
  Scenario: The guard names a write tool of the revisions feature that the name check misses, and lets its reads through
    Given a fixture tool "revisions_create" that requires "edit"
    And a fixture tool "revisions_list" that requires "read"
    Then the registered tool names containing any of "promot,demot,publish,upload" should be ""
    And the registered write tools whose names start with any of "revisions_,publishing_,v2_publish_" should be "revisions_create"

  Scenario: The catalogue explains how to connect a client and how to add a tool module
    Then the catalogue should have the headings "Connect a client" and "Add a tool module"
    And the catalogue should have the headings "Upload a game pack (REST, not a tool)" and "Tools"
    And the section "Upload a game pack (REST, not a tool)" should have a snippet naming "/api/content-items", "crmcp_", "Idempotency-Key" and "file=@"
    And the section "Upload a game pack (REST, not a tool)" should send its text fields with --form-string and only files with -F
    And its Claude Code snippet should name "/api/mcp" and "crmcp_"
    And its Claude Desktop snippet should name "/api/mcp" and "crmcp_"

  Scenario: The catalogue documents examples, adding an asset type and the upsert workflow
    Then the catalogue should have the headings "Examples" and "Add an asset type"
    And the catalogue should have the headings "The upsert workflow" and "Permission matrix"
