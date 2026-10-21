Feature: Database client
  The API talks to Postgres through one pool per process. Readiness pings it, and a connection the server drops must
  never crash the process.

  Scenario: Ping succeeds against a running database
    Given a database client for the test database
    When I ping the database
    Then the ping should succeed

  Scenario: Ping fails against a port where nothing listens
    Given a database client for a closed port
    When I ping the database
    Then the ping should fail

  Scenario: A connection dropped by the server is logged, not thrown
    Given a database client for the test database
    And the client holds an idle connection
    When the server terminates that connection
    Then the client should log a warning "idle database connection failed"
    And a later ping should succeed

  Scenario: Closing the client releases its connections
    Given a database client for the test database
    And the client holds an idle connection
    When I close the client
    Then the test database should have no connection from that client

  Scenario: Readiness reports a database nobody listens for as failed, and the process keeps serving
    Given an app whose readiness pings a database client for a closed port
    When I check readiness
    Then readiness should answer 503 with the database "failed" and the object store "ok"
    And liveness should still answer 200

  Scenario: Readiness recovers by itself when the database comes back
    Given an app whose readiness pings the test database through a proxy
    When the proxy drops every connection and refuses new ones
    And I check readiness
    Then readiness should answer 503 with the database "failed" and the object store "ok"
    When the proxy forwards again
    And I check readiness
    Then readiness should answer 200 with the database "ok" and the object store "ok"

  Scenario: Through the Cloud SQL connector the pool uses the connector's socket, the given user and database (spec 013)
    Given a database client for the test database through a fake Cloud SQL connector
    When I ask the database who I am
    Then it should answer the test database's user and database name
    When I close the client
    Then the fake connector should be closed

  Scenario: The local test database is not taken for a Cloud SQL instance (spec 013 T005)
    Then the test database should not be detected as Cloud SQL

  Scenario: A first Cloud SQL connection that fails is retried and the query succeeds (spec 013 T008)
    Given a database client for the test database through a fake Cloud SQL connector whose first socket fails
    When I ping the database
    Then the ping should succeed
    And the fake connector should have handed out 2 sockets

  Scenario: A full pool is not retried; the wait times out once and is logged as exhaustion (spec 015 T007)
    Given a database client for the test database through a fake Cloud SQL connector with a pool of 1
    And a slow query holds the pool's only connection
    When I ping the database
    Then the ping should fail with "timeout exceeded when trying to connect"
    And the fake connector should have handed out 1 sockets
    And the client should log a warning "database pool exhausted"
    And the client should not have logged "database connection failed, retrying once"
