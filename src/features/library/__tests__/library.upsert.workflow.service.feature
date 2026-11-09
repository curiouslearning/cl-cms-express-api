Feature: UpsertAssetsWorkflow structure (spec 021, T026)
  The apply is one class that owns the transaction and runs six named steps in order. No repository method writes a
  registry entry or another table as a side effect, and nothing else in the library tools writes registry entries.

  Scenario: The workflow's steps are the documented ones, in order
    Then the workflow runs these steps in order: "lockAndReplan, resolveReferences, writeAssets, writeSoundsAndSegments, writeRegistryEntries, collectTouched"
    And the workflow class declares those steps as methods in that order
    And the catalogue documents those steps in that order

  Scenario: Only the workflow writes registry entries for an upsert
    Then no batch write method of a repository calls the registry writer
    And no file under the library MCP tools calls the registry writer except the workflow
