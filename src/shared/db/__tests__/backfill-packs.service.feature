Feature: backfill-packs arguments (spec 034, CLT-205)

  Scenario Outline: The flags are parsed
    When I parse the backfill-packs arguments "<args>"
    Then the backfill-packs flags should be "<flags>"

    Examples:
      | args                         | flags                         |
      |                              | dry run no, deployment -      |
      | --dry-run                    | dry run yes, deployment -     |
      | --deployment test --dry-run  | dry run yes, deployment test  |

  Scenario Outline: Wrong flags are a usage error, exit code 2, with the usage line
    When I parse the backfill-packs arguments "<args>"
    Then parsing should fail with exit code 2 naming "<message>"
    And parsing should fail naming "usage: db backfill-packs [--dry-run] [--deployment <name>]"

    Examples:
      | args               | message                     |
      | --force            | Unknown option '--force'    |
      | extra              | Unexpected argument 'extra' |
      | --deployment       | argument missing            |
      | --dry-run=yes      | does not take an argument   |
      | --deployment=      | --deployment takes the deployment name |
