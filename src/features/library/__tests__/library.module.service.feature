Feature: The feature modules expose their services (spec 021 T014)
  The MCP tools call the service layer of the library and phonics features; their composition roots hand the services
  to src/app.ts, which wires them into the tool modules.

  Scenario: The library module returns its services
    When the library module is built
    Then its services should include the read, snapshots, syllables and sentences services

  Scenario: The phonics module returns its service
    When the phonics module is built
    Then its service should include the phonics operations
