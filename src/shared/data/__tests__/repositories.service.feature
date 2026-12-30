Feature: Choosing the data source (spec 008)
  DATA_SOURCE picks every repository at once: in-memory mocks, or Postgres through one database client.

  Scenario: The mock data source needs no database
    When I build the repositories for "mock"
    Then the engines should be "crwp, ftm"

  Scenario Outline: The mocks give a manifest to a group and delete it one after the other, as Postgres does (Git Issue #65)
    Given mock repositories with the pilot manifest "m-1" of a language without content and the group "g-1"
    When giving "m-1" to "g-1" and deleting <what> overlap in every way
    Then the group should never list a manifest that is gone

    Examples:
      | what         |
      | the manifest |
      | its language |

  Scenario: The postgres data source refuses to start without a database client
    When I build the repositories for "postgres" without a database
    Then building should fail with "DATA_SOURCE=postgres needs a database client"

  Scenario: Overrides replace single repositories
    When I build the repositories for "mock" with the engines repository replaced
    Then the engines should be ""
