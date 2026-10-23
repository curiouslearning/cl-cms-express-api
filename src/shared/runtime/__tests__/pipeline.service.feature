Feature: CircleCI pipeline
  `.circleci/config.yml` is checked statically: CircleCI is not reachable from the test run. Schema validation is done
  with the CircleCI CLI (quickstart.md).

  Background:
    Given the CircleCI config

  Scenario: The config is CircleCI 2.1 with every image pinned
    Then its version should be 2.1
    And it should use no orbs
    And every Docker image should be pinned to an exact version
    And every remote Docker should be pinned to "docker29"

  Scenario: gates checks every branch with the project's own gates
    Then the job "gates" should run, in order
      | command                                                                      |
      | npm ci                                                                       |
      | npm run lint                                                                 |
      | npm run typecheck                                                            |
      | npm run test:coverage -- --ci --reporters=default --reporters=jest-junit    |
      | npm run build                                                                |
      | docker build --platform linux/amd64 --provenance=false                      |
    And the job "gates" should cache npm on "package-lock.json"
    And the job "gates" should store test results from "reports/junit" even when tests fail
    And in the workflow "api", "gates" should have no context and no filters

  Scenario: main deploys to test, privately, after the gates
    Then in the workflow "api", the jobs should be chained
      | job             | requires      |
      | publish-image   | gates         |
      | deploy-test     | publish-image |
      | smoke-test-test | deploy-test   |
      | mark-tested     | smoke-test-test |
    And in the workflow "api", "publish-image", "deploy-test" and "smoke-test-test" should run only on "main" with the context "cl-cms-test"
    And in the workflow "api", "mark-tested" should run only on "main" with the context "cl-cms-test"
    And the job "deploy" should hand on "service-url", "revision" and "deploy-status" through the workspace
    And the job "mark-tested" should run "bash scripts/ci/mark-tested.sh workspace" after logging in to GCP
    And the job "promote-image" should run "bash scripts/ci/install-crane.sh" before "bash scripts/ci/promote-image.sh workspace"
    And in the workflow "api", "deploy-test" should deploy "test" with "private" access and at most 2 instances
    And in the workflow "api", "smoke-test-test" should check "private" access
    And the config should mark where P3's "migrate-test" goes

  Scenario: Prod only runs from a version tag, after an approval, with the restricted context
    Then every job in the workflow "release-prod" should run only for tags matching "/^v\d+\.\d+\.\d+$/" and no branch
    And in the workflow "release-prod", "hold-prod" should be an approval with no requirements
    And in the workflow "release-prod", the jobs should be chained
      | job             | requires      |
      | promote-image   | hold-prod     |
      | deploy-prod     | promote-image |
      | smoke-test-prod | deploy-prod   |
    And in the workflow "release-prod", every job but "hold-prod" should use the context "cl-cms-prod"
    And in the workflow "release-prod", "deploy-prod" should deploy "prod" with "public" access and at most 3 instances

  Scenario: Every job that talks to GCP uses a context and checks its settings first
    Then every workflow job that logs in to GCP should use a context
    And the jobs "deploy" and "promote-image" should check the deploy settings before logging in to GCP

  Scenario: Deploys of one environment run one at a time, in pipeline order
    Then in the workflow "api", "deploy-test", "smoke-test-test" and "mark-tested" should share the serial group "<< pipeline.project.slug >>/deploy-test"
    And in the workflow "release-prod", "deploy-prod" and "smoke-test-prod" should share the serial group "<< pipeline.project.slug >>/deploy-prod"
