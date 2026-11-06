Feature: register-library arguments (spec 019 T025)

  Scenario Outline: The flags are parsed
    When I parse the register-library arguments "<args>"
    Then the flags should be "<flags>"

    Examples:
      | args                                         | flags                              |
      |                                              | dry run no, language -, deployment - |
      | --dry-run                                    | dry run yes, language -, deployment - |
      | --language es                                | dry run no, language es, deployment - |
      | --deployment test --language es --dry-run    | dry run yes, language es, deployment test |

  Scenario Outline: Wrong flags are a usage error, exit code 2, with the usage line
    When I parse the register-library arguments "<args>"
    Then parsing should fail with exit code 2 naming "<message>"
    And parsing should fail naming "usage: db register-library [--dry-run] [--language <code>] [--deployment <name>]"

    Examples:
      | args               | message                      |
      | --force            | Unknown option '--force'     |
      | extra              | Unexpected argument 'extra'  |
      | --language         | argument missing             |
      | --deployment       | argument missing             |
      | --dry-run=yes      | does not take an argument    |
