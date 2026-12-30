Feature: A slow Postgres does not fail the Postgres suite (Git Issue #192)

  A database that stalls for some seconds used to pass the 20 s limit of a scenario, and the cleanup then failed
  on the 5 s wait for a connection, which hid the cause. Jest applies the limit to each scenario and to each hook.

  Scenario: The limits leave room for a stall of the database
    Then a scenario, and each hook, of "npm run test:db" may take 60 seconds
    And the test pool should wait 30 seconds for a connection
    And no test file should set a shorter limit for its scenarios or hooks
