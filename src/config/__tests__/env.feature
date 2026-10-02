Feature: Environment configuration
  Configuration is validated at startup so misconfiguration fails fast

  Scenario: Defaults are applied when variables are absent
    Given an empty environment
    When the configuration is loaded
    Then the port should be 3000
    And the environment should be "development"

  Scenario: An invalid port is rejected
    Given the environment variable "PORT" is set to "not-a-number"
    When the configuration is loaded
    Then loading should fail with a message mentioning "PORT"

  Scenario: CMS data comes from mocks by default
    Given an empty environment
    When the configuration is loaded
    Then the data source should be "mock"

  Scenario: CORS origins are read as a comma-separated list
    Given the environment variable "CORS_ORIGINS" is set to "https://cms.example.org, https://admin.example.org,"
    When the configuration is loaded
    Then the allowed CORS origins should be "https://cms.example.org,https://admin.example.org"

  Scenario: Mock auth is refused in production
    Given the environment variable "NODE_ENV" is set to "production"
    When the configuration is loaded
    Then loading should fail with a message mentioning "ALLOW_MOCK_AUTH"

  Scenario: Mock auth in production requires an explicit opt-in
    Given the environment variables "NODE_ENV=production" and "ALLOW_MOCK_AUTH=true"
    When the configuration is loaded
    Then the environment should be "production"

  Scenario: There is no default mock user
    Given the environment variable "MOCK_AUTH_DEFAULT_USER" is set to "admin@curiouslearning.org"
    When the configuration is loaded
    Then the configuration should not include "MOCK_AUTH_DEFAULT_USER"
