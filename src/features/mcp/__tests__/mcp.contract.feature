Feature: The tool catalogue and the scenarios cover every registered tool

  Scenario: Every tool registered in the app has a catalogue entry and a tagged scenario, and the reverse
    Given the app is built with its real tool modules
    When the catalogue and the tagged scenarios are checked
    Then there should be no problems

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

  Scenario: The catalogue explains how to connect a client and how to add a tool module
    Then the catalogue should have the headings "Connect a client" and "Add a tool module"
    And its Claude Code snippet should name "/api/mcp" and "crmcp_"
    And its Claude Desktop snippet should name "/api/mcp" and "crmcp_"

  Scenario: The catalogue documents examples, adding an asset type and the upsert workflow
    Then the catalogue should have the headings "Examples" and "Add an asset type"
    And the catalogue should have the headings "The upsert workflow" and "Permission matrix"
