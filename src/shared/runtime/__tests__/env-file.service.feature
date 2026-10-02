Feature: Loading an env file
  The server reads `.env` (or ENV_FILE) when present; the real environment always wins.

  Scenario: Values from the file are used
    Given an env file containing "PORT=4123"
    When the env file is loaded into an empty environment
    Then the environment should have "PORT" = "4123"
    And the loaded configuration should use port 4123

  Scenario: The real environment wins over the file
    Given an env file containing "PORT=4123"
    When the env file is loaded into an environment with "PORT" = "5000"
    Then the environment should have "PORT" = "5000"

  Scenario: A missing file changes nothing
    When a missing env file is loaded into an empty environment
    Then the environment should be empty
    And the loaded configuration should use port 3000

  Scenario: Comments and lines that do not parse are ignored
    Given an env file containing "# a comment|LOG_LEVEL=warn|this line is not an assignment"
    When the env file is loaded into an empty environment
    Then the environment should have "LOG_LEVEL" = "warn"
    And the environment should have only 1 variable
