Feature: Health checks
  As the platform (Cloud Run, Docker, a load balancer)
  I want liveness and readiness probes
  So that traffic only reaches an instance that can serve it

  Scenario Outline: Liveness answers while the process is up
    Given I am not signed in
    When I GET "<path>"
    Then the response status should be 200
    And the response field "status" should equal "ok"

    Examples:
      | path         |
      | /health      |
      | /health/live |

  Scenario: Readiness checks the object store (there is no database)
    Given I am not signed in
    When I GET "/health/ready"
    Then the response status should be 200
    And the response should be exactly:
      """
      { "status": "ready", "checks": { "objectStore": "ok" } }
      """

  Scenario: A failing check makes the instance not ready, without details
    Given the object store fails with "bucket unreachable"
    When I GET "/health/ready"
    Then the response status should be 503
    And the response should be exactly:
      """
      { "status": "not-ready", "checks": { "objectStore": "failed" } }
      """
    And the response body should not contain "bucket unreachable"

  Scenario: A draining instance is not ready but still alive
    Given the server is draining
    When I GET "/health/ready"
    Then the response status should be 503
    And the response field "status" should equal "draining"
    When I GET "/health/live"
    Then the response status should be 200

  Scenario: While draining, responses ask clients to close the connection
    Given the server is draining
    When I GET "/health/live" with the header "Connection" set to "keep-alive"
    Then the response header "Connection" should be "close"

  Scenario: Outside draining, keep-alive connections stay open
    When I GET "/health/live" with the header "Connection" set to "keep-alive"
    Then the response header "Connection" should be "keep-alive"

  Scenario: In Postgres mode readiness also checks the database (spec 008)
    Given the server checks a database that answers
    When I GET "/health/ready"
    Then the response status should be 200
    And the response should be exactly:
      """
      { "status": "ready", "checks": { "objectStore": "ok", "database": "ok" } }
      """

  Scenario: A failing database makes the instance not ready, without details (spec 008)
    Given the server checks a database that fails with "connect ECONNREFUSED 127.0.0.1:5432"
    When I GET "/health/ready"
    Then the response status should be 503
    And the response should be exactly:
      """
      { "status": "not-ready", "checks": { "objectStore": "ok", "database": "failed" } }
      """
    And the response body should not contain "ECONNREFUSED"
