Feature: Health check
  As an operator
  I want a health endpoint
  So that I can tell whether the service is running

  Scenario: Service reports it is healthy
    When I request GET /health
    Then the response status should be 200
    And the response should report status "ok"
