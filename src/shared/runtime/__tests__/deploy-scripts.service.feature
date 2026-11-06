Feature: CI scripts that publish the image and request its test deploy
  The scripts in `scripts/ci/` run under bash with stub `gcloud`, `docker` and `git` commands that record their
  arguments, so no network or GCP project is needed. The stub `git clone` makes a fake cl-cms-infra-tofu checkout
  whose `scripts/ci/propose-pin.sh` records its arguments too. The variables GitHub Actions sets (`GITHUB_SHA`,
  `GITHUB_SERVER_URL`, `GITHUB_REPOSITORY`), the test Environment's `AR_REPO` and the repository's `INFRA_REPO` and
  the test Environment's `INFRA_REPO_TOKEN` are set per scenario.

  Scenario: Every CI script is valid bash, stops on errors and never traces commands
    Given the scripts in "scripts/ci"
    Then each should pass "bash -n"
    And each should run with "set -euo pipefail"
    And none should enable command tracing

  Scenario: Publishing pushes the commit's image and hands its digest on
    Given the test variables
    When "publish-image.sh" runs with the workspace
    Then it should succeed
    And docker should have been called with "build --platform linux/amd64 --provenance=false"
    And docker should have been called with "--label org.opencontainers.image.revision=0123456789abcdef0123456789abcdef01234567"
    And docker should have been called with "--label org.opencontainers.image.source=https://github.com/curiouslearning/cl-cms-express-api"
    And docker should have been called with "push us-central1-docker.pkg.dev/cl-cms-test/cl-cms/api:0123456789abcdef0123456789abcdef01234567"
    And the workspace "image-ref" should be the image by digest
    And no temporary files should remain

  Scenario: Publishing fails when the registry reports no digest
    Given the test variables
    And the registry reports the digest ""
    When "publish-image.sh" runs with the workspace
    Then it should fail saying "could not read the digest"
    And no temporary files should remain

  Scenario Outline: Publishing names a missing variable before building
    Given the test variables
    And no "<variable>"
    When "publish-image.sh" runs with the workspace
    Then it should fail saying "missing environment variable(s): <variable>"
    And docker should not have been called

    Examples:
      | variable          |
      | AR_REPO           |
      | GITHUB_SHA        |
      | GITHUB_SERVER_URL |
      | GITHUB_REPOSITORY |

  Scenario: Publishing refuses a GITHUB_SHA that is not a commit hash
    Given the test variables
    And "GITHUB_SHA" is "main"
    When "publish-image.sh" runs with the workspace
    Then it should fail saying "GITHUB_SHA is not a commit hash"
    And docker should not have been called

  Scenario: Publishing once builds the commit's image when the registry does not have it yet
    Given the test variables
    And the registry does not have the image yet
    When "publish-image-once.sh" runs with the workspace
    Then it should succeed
    And docker should have been called with "push us-central1-docker.pkg.dev/cl-cms-test/cl-cms/api:0123456789abcdef0123456789abcdef01234567"
    And the workspace "image-ref" should be the image by digest

  Scenario: Publishing once reuses an image the registry already has
    Given the test variables
    When "publish-image-once.sh" runs with the workspace
    Then it should succeed
    And docker should not have been called
    And the workspace "image-ref" should be the image by digest

  Scenario: Publishing once names a missing GITHUB_SHA before looking anything up
    Given the test variables
    And no "GITHUB_SHA"
    When "publish-image-once.sh" runs with the workspace
    Then it should fail saying "missing environment variable(s): GITHUB_SHA"
    And gcloud should not have been called

  Scenario: Requesting the test deploy runs the infra repository's propose-pin for the published image
    Given the pin request variables
    And the workspace has the published image
    When "request-test-deploy.sh" runs with the workspace
    Then it should succeed
    And git should have been called with "clone -q --depth 1 --branch main https://x-access-token@github.com/curiouslearning/cl-cms-infra-tofu.git"
    And git should have read the token through its askpass helper
    And no command line should contain the token
    And the infra checkout's propose-pin should have been called with "api <image> 0123456789abcdef0123456789abcdef01234567"
    And propose-pin should have run with "SOURCE_REPO=curiouslearning/cl-cms-express-api"
    And no temporary files should remain

  Scenario: Requesting the test deploy clones the INFRA_BASE branch when one is set
    Given the pin request variables
    And the workspace has the published image
    And "INFRA_BASE" is "stack-pins"
    When "request-test-deploy.sh" runs with the workspace
    Then it should succeed
    And git should have been called with "--branch stack-pins"

  Scenario Outline: Requesting the test deploy names a missing variable before cloning
    Given the pin request variables
    And the workspace has the published image
    And no "<variable>"
    When "request-test-deploy.sh" runs with the workspace
    Then it should fail saying "missing environment variable(s): <variable>"
    And git should not have been called

    Examples:
      | variable         |
      | INFRA_REPO       |
      | INFRA_REPO_TOKEN |
      | GITHUB_SHA       |

  Scenario: Requesting the test deploy needs the image publish-image recorded
    Given the pin request variables
    When "request-test-deploy.sh" runs with the workspace
    Then it should fail saying "image-ref not found: publish-image must run first"
    And git should not have been called

  Scenario: Requesting the test deploy refuses an INFRA_REPO that is not owner/name
    Given the pin request variables
    And the workspace has the published image
    And "INFRA_REPO" is "https://github.com/curiouslearning/cl-cms-infra-tofu"
    When "request-test-deploy.sh" runs with the workspace
    Then it should fail saying "INFRA_REPO must be owner/name"
    And git should not have been called

  Scenario: Requesting the test deploy refuses a GITHUB_SHA that is not a commit hash
    Given the pin request variables
    And the workspace has the published image
    And "GITHUB_SHA" is "main"
    When "request-test-deploy.sh" runs with the workspace
    Then it should fail saying "GITHUB_SHA is not a commit hash"
    And git should not have been called
