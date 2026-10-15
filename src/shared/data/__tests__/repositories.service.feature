Feature: Choosing the data source (spec 008)
  DATA_SOURCE picks every repository at once: in-memory mocks, or Postgres through one database client.

  Scenario: The mock data source needs no database
    When I build the repositories for "mock"
    Then the engines should be "crwp, ftm"

  Scenario: The postgres data source refuses to start without a database client
    When I build the repositories for "postgres" without a database
    Then building should fail with "DATA_SOURCE=postgres needs a database client"

  Scenario: Overrides replace single repositories
    When I build the repositories for "mock" with the engines repository replaced
    Then the engines should be ""
