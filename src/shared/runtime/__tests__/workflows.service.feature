Feature: GitHub Actions workflows
  `.github/workflows/*.yml` is checked statically: GitHub is not reachable from the test run. actionlint and zizmor
  check the syntax and security in CI (the `workflows` job). Only test is ever built for; dev and prod are placeholders.

  Scenario: The checks run on pull requests into main and develop, and on a push to main
    Given the workflow "ci.yml"
    Then it should have only the triggers "pull_request" and "push"
    And it should run on a pull request into "main" and "develop"
    And it should run on a push to "main" only

  Scenario: gates builds once and boots the built server (spec 074)
    Given the workflow "ci.yml"
    Then the job "gates" should run "bash scripts/ci/boot-check.sh"
    And the job "gates" should not run "npm run build"

  Scenario: gates checks the spec documents against the pull request's base (Git Issue #137)
    Given the workflow "ci.yml"
    Then the job "gates" should run "npm run specs:check -- --base FETCH_HEAD"
    And the job "gates" should run "git fetch --no-tags --depth=1 origin"
    And the job "gates" should set "BASE_REF" to "${{ github.base_ref }}"
    And the job "gates" should run "npm run specs:check" after the step using "actions/checkout"

  Scenario: gates requires every fragment stamped on a pull request into main and on a push to main (Git Issue #137)
    Given the workflow "ci.yml"
    Then the job "gates" should run "main) git fetch --no-tags --depth=1 origin main && npm run specs:check -- --base FETCH_HEAD --require-stamped ;;"
    And the job "gates" should run "'') npm run specs:check -- --require-stamped ;;"

  Scenario: The Postgres tests run as four shards, each with its own Postgres and the threshold off (Git Issue #131)
    Given the workflow "ci.yml"
    Then the job "test-db-shard" should run the matrix "shard" over "1", "2", "3" and "4"
    And the job "test-db-shard" should have a "postgres:16.14" service
    And the job "test-db-shard" should run "npm run test:db" with its shard of 4 and the coverage threshold off
    And the job "test-db-shard" should set "SHARD" to the matrix "shard"
    And the job "test-db-shard" should keep "coverage/db/coverage-final.json" as the artifact "test-db-coverage-${{ matrix.shard }}"
    And the job "test-db-shard" should keep its artifacts for 3 days

  Scenario: test-db merges every shard's coverage and applies the threshold, and is red when a shard is not green
    Given the workflow "ci.yml"
    Then the job "test-db" should need "test-db-shard"
    And the job "test-db" should always run, even when the run was cancelled
    And the job "test-db" should first fail unless the result of "test-db-shard" is "success"
    And the job "test-db" should run "npm run test:db:merge-coverage -- coverage/db-shards 4" after the step using "actions/download-artifact"
    And the job "test-db" should not run "npm run test:db --"

  Scenario: publish-image runs only on a push to main, after every check, in the test Environment, keyless
    Given the workflow "ci.yml"
    Then the job "publish-image" should need "gates", "test-db", "ci-scripts" and "workflows"
    And the job "publish-image" should run only on a push to "main"
    And the job "publish-image" should run in the Environment "test"
    And the job "publish-image" should have the permissions
      | permission | access |
      | contents   | read   |
      | id-token   | write  |
    And the job "publish-image" should run "bash scripts/ci/publish-image-once.sh" after the step using "google-github-actions/auth"
    And the job "publish-image" should not set any "CIRCLE_" variable
    And the job "publish-image" should not set any "GITHUB_" variable

  Scenario: request-test-deploy proposes the published image to cl-cms-infra-tofu, one run at a time
    Given the workflow "ci.yml"
    Then the job "request-test-deploy" should need "publish-image"
    And the job "request-test-deploy" should run only on a push to "main"
    And the job "request-test-deploy" should have the permissions
      | permission | access |
      | contents   | read   |
    And the job "request-test-deploy" should run "bash scripts/ci/request-test-deploy.sh"
    And the job "request-test-deploy" should be in the concurrency group "pin-test", never cancelled
    And the job "request-test-deploy" should run in the Environment "test"

  Scenario: dev.yml is a placeholder that fails closed
    Given the workflow "dev.yml"
    Then it should only run by hand
    And it should grant no permissions
    And every job should only run steps that print an error and "exit 1"

  Scenario: No workflow logs in to GCP or publishes outside publish-image
    Given every workflow
    Then only the job "publish-image" in "ci.yml" should use "google-github-actions/auth"
    And only the job "publish-image" in "ci.yml" should ask for "id-token: write"
