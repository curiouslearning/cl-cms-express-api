Feature: CI scripts that talk to GCP
  The scripts in `scripts/ci/` run under bash with stub `gcloud`, `docker` and `curl` commands that record their
  arguments, so no network or GCP project is needed. Context variables are set per scenario.

  Scenario: Every CI script is valid bash, stops on errors and never traces commands
    Given the scripts in "scripts/ci"
    Then each should pass "bash -n"
    And each should run with "set -euo pipefail"
    And none should enable command tracing

  Scenario: Login exchanges the CircleCI OIDC token through Workload Identity Federation
    Given the test context variables
    When "gcp-auth.sh" runs
    Then it should succeed
    And gcloud should have been called with "iam workload-identity-pools create-cred-config projects/123456789012/locations/global/workloadIdentityPools/circleci/providers/circleci"
    And gcloud should have been called with "--service-account=cl-cms-deployer@cl-cms-test.iam.gserviceaccount.com"
    And gcloud should have been called with "auth login --cred-file="
    And gcloud should have been called with "config set project cl-cms-test"
    And the output should not contain the OIDC token

  Scenario: Login without an OIDC token says the job needs a context
    Given the test context variables
    And no "CIRCLE_OIDC_TOKEN"
    When "gcp-auth.sh" runs
    Then it should fail saying "the job must use a CircleCI context"
    And gcloud should not have been called

  Scenario Outline: Login names a missing context variable before calling gcloud
    Given the test context variables
    And no "<variable>"
    When "gcp-auth.sh" runs
    Then it should fail saying "missing environment variable(s): <variable>"
    And gcloud should not have been called

    Examples:
      | variable                   |
      | GOOGLE_PROJECT_ID          |
      | GOOGLE_PROJECT_NUMBER      |
      | OIDC_WIP_ID                |
      | OIDC_WIP_PROVIDER_ID       |
      | OIDC_SERVICE_ACCOUNT_EMAIL |

  Scenario: Publishing pushes the commit's image and hands its digest on
    Given the test context variables
    When "publish-image.sh" runs with the workspace
    Then it should succeed
    And docker should have been called with "build --platform linux/amd64 --provenance=false"
    And docker should have been called with "push us-central1-docker.pkg.dev/cl-cms-test/cl-cms/api:0123456789abcdef0123456789abcdef01234567"
    And the workspace "image-ref" should be the image by digest
    And no temporary files should remain

  Scenario: Publishing fails when the registry reports no digest
    Given the test context variables
    And the registry reports the digest ""
    When "publish-image.sh" runs with the workspace
    Then it should fail saying "could not read the digest"
    And no temporary files should remain

  Scenario Outline: Publishing names a missing context variable before building
    Given the test context variables
    And no "<variable>"
    When "publish-image.sh" runs with the workspace
    Then it should fail saying "missing environment variable(s): <variable>"
    And docker should not have been called

    Examples:
      | variable    |
      | AR_REPO     |
      | CIRCLE_SHA1 |

  Scenario: The test deploy runs the image by digest, privately, with the committed settings
    Given the test context variables
    And the workspace holds the image by digest
    When "deploy-cloud-run.sh" runs for "test" with "private" access and 2 instances
    Then it should succeed
    And gcloud should have been called with "run deploy cl-cms-api"
    And the deploy should use
      | argument                                                                                                                  |
      | --image=us-central1-docker.pkg.dev/cl-cms-test/cl-cms/api@sha256:aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa |
      | --region=us-central1                                                                                                      |
      | --service-account=cl-cms-api-runtime@cl-cms-test.iam.gserviceaccount.com                                                  |
      | --port=3000                                                                                                               |
      | --cpu=1                                                                                                                   |
      | --memory=1Gi                                                                                                              |
      | --timeout=300                                                                                                             |
      | --min-instances=0                                                                                                         |
      | --max-instances=2                                                                                                         |
      | --env-vars-file=deploy/test.env.yaml                                                                                      |
      | --startup-probe=httpGet.path=/health/ready,httpGet.port=3000,periodSeconds=5,timeoutSeconds=3,failureThreshold=24         |
      | --liveness-probe=httpGet.path=/health/live,httpGet.port=3000,periodSeconds=30,timeoutSeconds=3,failureThreshold=3         |
      | --no-allow-unauthenticated                                                                                                |
    And the workspace "service-url" should be "https://cl-cms-api-abc123-uc.a.run.app"

  Scenario Outline: A deploy that breaks a safety rule never reaches Cloud Run
    Given the test context variables
    And the workspace holds the image by digest
    When "deploy-cloud-run.sh" runs for "<env>" with "<access>" access and 2 instances
    Then it should fail saying "<message>"
    And gcloud should not have been called

    Examples:
      | env  | access  | message                   |
      | test | public  | must be deployed private  |
      | prod | public  | never allowed in prod     |
      | prod | private | never allowed in prod     |

  Scenario Outline: Only an image pinned by digest in the environment's registry is deployed
    Given the test context variables
    And the workspace holds the image "<image>"
    When "deploy-cloud-run.sh" runs for "test" with "private" access and 2 instances
    Then it should fail saying "<message>"
    And gcloud should not have been called

    Examples:
      | image                                                                                                                 | message                 |
      | us-central1-docker.pkg.dev/cl-cms-test/cl-cms/api:0123456789abcdef0123456789abcdef01234567                            | must be pinned by digest |
      | us-central1-docker.pkg.dev/other/repo/api@sha256:aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa     | is not in               |

  Scenario: A private service that anyone can call fails the deploy
    Given the test context variables
    And the workspace holds the image by digest
    And the service's invokers are "allUsers"
    When "deploy-cloud-run.sh" runs for "test" with "private" access and 2 instances
    Then it should fail saying "can be called without signing in"

  Scenario: A missing context variable is named before anything runs
    Given the test context variables
    And the workspace holds the image by digest
    And no "RUNTIME_SERVICE_ACCOUNT"
    When "deploy-cloud-run.sh" runs for "test" with "private" access and 2 instances
    Then it should fail saying "RUNTIME_SERVICE_ACCOUNT"
    And gcloud should not have been called

  Scenario: The private smoke test uses an identity token and checks that anonymous calls are refused
    Given the test context variables
    And the workspace holds the service URL
    When "smoke-test.sh" runs with "private" access
    Then it should succeed
    And curl should have been called with "https://iamcredentials.googleapis.com/v1/projects/-/serviceAccounts/cl-cms-deployer@cl-cms-test.iam.gserviceaccount.com:generateIdToken"
    And curl should have sent "Authorization: Bearer fake-id-token" to "https://cl-cms-api-abc123-uc.a.run.app/health/ready"

  Scenario: The smoke test fails when a private service answers anonymous calls
    Given the test context variables
    And the workspace holds the service URL
    And anonymous calls get 200
    When "smoke-test.sh" runs with "private" access
    Then it should fail saying "must refuse it"

  Scenario: The smoke test retries a cold start, then gives up
    Given the test context variables
    And the workspace holds the service URL
    And signed-in calls get 503
    When "smoke-test.sh" runs with "private" access
    Then it should fail saying "did not answer 200 after 3 attempts"

  Scenario: Promotion refuses before copying while prod would run mock sign-in
    Given the prod context variables
    When "promote-image.sh" runs with the workspace
    Then it should fail saying "never allowed in prod"
    And curl should not have been called
    And gcloud should not have been called
