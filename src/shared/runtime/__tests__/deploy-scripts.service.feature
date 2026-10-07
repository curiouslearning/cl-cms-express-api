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
      | --no-traffic                                                                                                              |
    And gcloud should have been called with "run services get-iam-policy cl-cms-api" before "run deploy cl-cms-api"
    And gcloud should have been called with "run revisions describe cl-cms-api-00042-abc" before "run services update-traffic"
    And gcloud should have been called with "run services update-traffic cl-cms-api --region=us-central1 --to-revisions=cl-cms-api-00042-abc=100"
    And the workspace "service-url" should be "https://cl-cms-api-abc123-uc.a.run.app"
    And the workspace "revision" should be "cl-cms-api-00042-abc"
    And the workspace "deploy-status" should be "deployed"

  Scenario: A deploy older than the serving commit is skipped, not rolled back
    Given the test context variables
    And the workspace holds the image by digest
    And the serving revision was deployed from commit "fedcba9876543210fedcba9876543210fedcba98"
    And that commit is a descendant of this pipeline's commit
    When "deploy-cloud-run.sh" runs for "test" with "private" access and 2 instances
    Then it should succeed
    And git should have been called with "merge-base --is-ancestor 0123456789abcdef0123456789abcdef01234567 fedcba9876543210fedcba9876543210fedcba98"
    And gcloud should not have been called with "run deploy"
    And the workspace "deploy-status" should be "superseded"

  Scenario: A serving commit the checkout lacks is fetched before deciding
    Given the test context variables
    And the workspace holds the image by digest
    And the serving revision was deployed from commit "fedcba9876543210fedcba9876543210fedcba98"
    And the checkout does not have that commit
    And that commit is a descendant of this pipeline's commit
    When "deploy-cloud-run.sh" runs for "test" with "private" access and 2 instances
    Then it should succeed
    And git should have been called with "fetch --quiet origin fedcba9876543210fedcba9876543210fedcba98"
    And the workspace "deploy-status" should be "superseded"

  Scenario: A serving commit that cannot be fetched stops the deploy
    Given the test context variables
    And the workspace holds the image by digest
    And the serving revision was deployed from commit "fedcba9876543210fedcba9876543210fedcba98"
    And the checkout does not have that commit
    And it cannot be fetched
    When "deploy-cloud-run.sh" runs for "test" with "private" access and 2 instances
    Then it should fail saying "cannot fetch commit fedcba9876543210fedcba9876543210fedcba98"
    And gcloud should not have been called with "run deploy"

  Scenario: A deploy newer than the serving commit goes ahead
    Given the test context variables
    And the workspace holds the image by digest
    And the serving revision was deployed from commit "fedcba9876543210fedcba9876543210fedcba98"
    When "deploy-cloud-run.sh" runs for "test" with "private" access and 2 instances
    Then it should succeed
    And gcloud should have been called with "run deploy cl-cms-api"
    And the workspace "deploy-status" should be "deployed"

  Scenario: Re-running the deploy of the serving commit goes ahead without asking git
    Given the test context variables
    And the workspace holds the image by digest
    And the serving revision was deployed from commit "0123456789abcdef0123456789abcdef01234567"
    When "deploy-cloud-run.sh" runs for "test" with "private" access and 2 instances
    Then it should succeed
    And git should not have been called with "merge-base"
    And gcloud should have been called with "run deploy cl-cms-api"

  Scenario: Prod deploys an approved older commit as a rollback, and says so
    Given the prod context variables
    And a project whose "prod" env file has mock sign-in off
    And the workspace holds the image by digest
    And the service's invokers are "allUsers"
    And the serving revision was deployed from commit "fedcba9876543210fedcba9876543210fedcba98"
    And that commit is a descendant of this pipeline's commit
    When "deploy-cloud-run.sh" runs for "prod" with "public" access and 3 instances
    Then it should succeed
    And the output should say "Rolling back from cl-cms-api-00042-abc (fedcba9876543210fedcba9876543210fedcba98) to 0123456789abcdef0123456789abcdef01234567"
    And gcloud should have been called with "run deploy cl-cms-api"
    And gcloud should have been called with "run services update-traffic"
    And the workspace "deploy-status" should be "deployed"

  Scenario: Prod deploys even when the serving commit cannot be compared
    Given the prod context variables
    And a project whose "prod" env file has mock sign-in off
    And the workspace holds the image by digest
    And the service's invokers are "allUsers"
    And the serving revision was deployed from commit "fedcba9876543210fedcba9876543210fedcba98"
    And the checkout does not have that commit
    And it cannot be fetched
    When "deploy-cloud-run.sh" runs for "prod" with "public" access and 3 instances
    Then it should succeed
    And gcloud should have been called with "run deploy cl-cms-api"
    And the workspace "deploy-status" should be "deployed"

  Scenario: Prod re-runs the serving commit's release
    Given the prod context variables
    And a project whose "prod" env file has mock sign-in off
    And the workspace holds the image by digest
    And the service's invokers are "allUsers"
    And the serving revision was deployed from commit "0123456789abcdef0123456789abcdef01234567"
    When "deploy-cloud-run.sh" runs for "prod" with "public" access and 3 instances
    Then it should succeed
    And git should not have been called with "merge-base"
    And gcloud should have been called with "run deploy cl-cms-api"
    And the workspace "deploy-status" should be "deployed"

  Scenario: A serving revision without a commit-sha label does not block the deploy
    Given the test context variables
    And the workspace holds the image by digest
    And the serving revision has no commit-sha label
    When "deploy-cloud-run.sh" runs for "test" with "private" access and 2 instances
    Then it should succeed
    And the output should say "has no commit-sha label"
    And git should not have been called with "merge-base"
    And gcloud should have been called with "run deploy cl-cms-api"

  Scenario: A git error while comparing commits stops the test deploy
    Given the test context variables
    And the workspace holds the image by digest
    And the serving revision was deployed from commit "fedcba9876543210fedcba9876543210fedcba98"
    And git cannot compare the commits
    When "deploy-cloud-run.sh" runs for "test" with "private" access and 2 instances
    Then it should fail saying "git merge-base failed (128)"
    And gcloud should not have been called with "run deploy"

  Scenario: The first deploy creates the service private and sends it traffic directly
    Given the test context variables
    And the workspace holds the image by digest
    And the service does not exist yet
    When "deploy-cloud-run.sh" runs for "test" with "private" access and 2 instances
    Then it should succeed
    And the deploy should not use "--no-traffic"
    And gcloud should not have been called with "update-traffic"
    And the IAM policy should only be read after the deploy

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

  Scenario Outline: An existing service that anyone can call is refused before the new revision is deployed
    Given the test context variables
    And the workspace holds the image by digest
    And the service's invokers are "<member>"
    When "deploy-cloud-run.sh" runs for "test" with "private" access and 2 instances
    Then it should fail saying "before deploying: cl-cms-api can be called without signing in"
    And gcloud should not have been called with "run deploy"

    Examples:
      | member                |
      | allUsers              |
      | allAuthenticatedUsers |

  Scenario: An existing service that is not public is refused before a public deploy
    Given the prod context variables
    And a project whose "prod" env file has mock sign-in off
    And the workspace holds the image by digest
    When "deploy-cloud-run.sh" runs for "prod" with "public" access and 3 instances
    Then it should fail saying "before deploying: cl-cms-api is not public"
    And gcloud should not have been called with "run deploy"

  Scenario: A first public deploy that comes up private fails after the deploy
    Given the prod context variables
    And a project whose "prod" env file has mock sign-in off
    And the workspace holds the image by digest
    And the service does not exist yet
    When "deploy-cloud-run.sh" runs for "prod" with "public" access and 3 instances
    Then it should fail saying "cl-cms-api is not public"
    And gcloud should have been called with "--allow-unauthenticated"

  Scenario: A public deploy with mock sign-in off moves traffic once anyone can call it
    Given the prod context variables
    And a project whose "prod" env file has mock sign-in off
    And the workspace holds the image by digest
    And the service's invokers are "allUsers"
    When "deploy-cloud-run.sh" runs for "prod" with "public" access and 3 instances
    Then it should succeed
    And gcloud should have been called with "--allow-unauthenticated"
    And gcloud should have been called with "run services update-traffic"

  Scenario: A new revision that runs another image never gets traffic
    Given the test context variables
    And the workspace holds the image by digest
    And the new revision runs "us-central1-docker.pkg.dev/cl-cms-test/cl-cms/api@sha256:bbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb"
    When "deploy-cloud-run.sh" runs for "test" with "private" access and 2 instances
    Then it should fail saying "expected us-central1-docker.pkg.dev/cl-cms-test/cl-cms/api@sha256:aaaa"
    And gcloud should not have been called with "update-traffic"

  Scenario: A new revision that is not the latest ready one never gets traffic
    Given the test context variables
    And the workspace holds the image by digest
    And the latest ready revision is "cl-cms-api-00041-xyz"
    When "deploy-cloud-run.sh" runs for "test" with "private" access and 2 instances
    Then it should fail saying "is not ready"
    And gcloud should not have been called with "update-traffic"

  Scenario: A missing context variable is named before anything runs
    Given the test context variables
    And the workspace holds the image by digest
    And no "RUNTIME_SERVICE_ACCOUNT"
    When "deploy-cloud-run.sh" runs for "test" with "private" access and 2 instances
    Then it should fail saying "RUNTIME_SERVICE_ACCOUNT"
    And gcloud should not have been called

  Scenario: The private smoke test uses an identity token and checks that anonymous calls are refused
    Given the test context variables
    And the workspace holds the service URL and the deployed revision
    When "smoke-test.sh" runs with "private" access
    Then it should succeed
    And curl should have been called with "https://iamcredentials.googleapis.com/v1/projects/-/serviceAccounts/cl-cms-deployer@cl-cms-test.iam.gserviceaccount.com:generateIdToken"
    And curl should have sent "Authorization: Bearer fake-id-token" to "https://cl-cms-api-abc123-uc.a.run.app/health/ready"
    And no temporary files should remain

  Scenario: The smoke test accepts 401 as a refused anonymous call
    Given the test context variables
    And the workspace holds the service URL
    And anonymous calls get 401
    When "smoke-test.sh" runs with "private" access
    Then it should succeed

  Scenario: The smoke test retries a cold start until it answers 200
    Given the test context variables
    And the workspace holds the service URL
    And signed-in calls get 503, 503, 200 in turn
    When "smoke-test.sh" runs with "private" access
    Then it should succeed

  Scenario: The public smoke test sends no token
    Given the prod context variables
    And the workspace holds the service URL and the deployed revision
    And anonymous calls get 200
    When "smoke-test.sh" runs with "public" access
    Then it should succeed
    And curl should not have been called with "iamcredentials"
    And gcloud should not have been called with "print-access-token"

  Scenario: The smoke test fails when another deploy has replaced the revision
    Given the test context variables
    And the workspace holds the service URL and the deployed revision
    And the revision serving traffic is "cl-cms-api-00043-new"
    When "smoke-test.sh" runs with "private" access
    Then it should fail saying "serves cl-cms-api-00043-new, not cl-cms-api-00042-abc"
    And curl should not have been called with "/health/ready"

  Scenario: The smoke test refuses to run without the deployed revision
    Given the test context variables
    And the workspace holds the service URL but no revision
    When "smoke-test.sh" runs with "private" access
    Then it should fail saying "revision not found"
    And curl should not have been called

  Scenario: The smoke test skips a superseded deploy without calling the service
    Given the test context variables
    And the deploy was superseded
    When "smoke-test.sh" runs with "private" access
    Then it should succeed
    And curl should not have been called
    And gcloud should not have been called

  Scenario: The smoke test refuses to run without the deploy status
    Given the test context variables
    And the workspace holds the service URL but no deploy status
    When "smoke-test.sh" runs with "private" access
    Then it should fail saying "deploy-status not found"
    And curl should not have been called

  Scenario: The smoke test refuses an unknown deploy status
    Given the test context variables
    And the deploy status is "skipped"
    When "smoke-test.sh" runs with "private" access
    Then it should fail saying "unknown deploy status"
    And curl should not have been called

  Scenario: The smoke test explains a missing access token
    Given the test context variables
    And the workspace holds the service URL
    And gcloud cannot print an access token
    When "smoke-test.sh" runs with "private" access
    Then it should fail saying "could not get an access token"
    And curl should not have been called
    And no temporary files should remain

  Scenario: The smoke test explains a refused identity token
    Given the test context variables
    And the workspace holds the service URL
    And the IAM Credentials API refuses to mint an identity token
    When "smoke-test.sh" runs with "private" access
    Then it should fail saying "roles/iam.serviceAccountOpenIdTokenCreator"
    And no temporary files should remain

  Scenario Outline: The smoke test names a missing context variable
    Given the test context variables
    And the workspace holds the service URL and the deployed revision
    And no "<variable>"
    When "smoke-test.sh" runs with "private" access
    Then it should fail saying "missing environment variable(s): <variable>"
    And curl should not have been called

    Examples:
      | variable                   |
      | OIDC_SERVICE_ACCOUNT_EMAIL |
      | CLOUD_RUN_SERVICE          |
      | GOOGLE_COMPUTE_REGION      |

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
    And crane should not have been called
    And gcloud should not have been called

  Scenario: Promotion copies the tested image by digest, verifies it, then adds the release tag
    Given the prod context variables
    And a project whose "prod" env file has mock sign-in off
    And the release tag is "v1.2.3"
    When "promote-image.sh" runs with the workspace
    Then it should succeed
    And crane should have been called with "digest us-central1-docker.pkg.dev/cl-cms-test/cl-cms/api:tested-0123456789abcdef0123456789abcdef01234567"
    And crane should have been called with "copy us-central1-docker.pkg.dev/cl-cms-test/cl-cms/api@sha256:aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa us-central1-docker.pkg.dev/crparent-cms/cl-cms/api:0123456789abcdef0123456789abcdef01234567"
    And crane should have been called with "digest us-central1-docker.pkg.dev/crparent-cms/cl-cms/api:0123456789abcdef0123456789abcdef01234567" before "tag us-central1-docker.pkg.dev/crparent-cms/cl-cms/api@sha256:aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa v1.2.3"
    And the workspace "image-ref" should be the image by digest
    And no temporary files should remain

  Scenario: Promotion refuses a commit whose image did not pass the test smoke test
    Given the prod context variables
    And a project whose "prod" env file has mock sign-in off
    And the image has no tested tag
    When "promote-image.sh" runs with the workspace
    Then it should fail saying "passed smoke-test-test"
    And crane should not have been called with "copy"
    And the workspace should not contain "image-ref"

  Scenario: Promotion stops without a release tag when the copied digest differs
    Given the prod context variables
    And a project whose "prod" env file has mock sign-in off
    And the release tag is "v1.2.3"
    And the copied image has the digest "sha256:bbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb"
    When "promote-image.sh" runs with the workspace
    Then it should fail saying "the digest changed during the copy"
    And crane should not have been called with "tag "
    And the workspace should not contain "image-ref"
    And no temporary files should remain

  Scenario Outline: Promotion names a missing context variable before copying
    Given the prod context variables
    And a project whose "prod" env file has mock sign-in off
    And no "<variable>"
    When "promote-image.sh" runs with the workspace
    Then it should fail saying "missing environment variable(s): <variable>"
    And crane should not have been called

    Examples:
      | variable       |
      | SOURCE_AR_REPO |
      | AR_REPO        |
      | CIRCLE_SHA1    |

  Scenario: A smoke-tested image is marked tested in the test registry
    Given the test context variables
    And the workspace holds the image by digest
    And the test deploy went ahead
    When "mark-tested.sh" runs with the workspace
    Then it should succeed
    And gcloud should have been called with "artifacts docker tags add us-central1-docker.pkg.dev/cl-cms-test/cl-cms/api@sha256:aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa us-central1-docker.pkg.dev/cl-cms-test/cl-cms/api:tested-0123456789abcdef0123456789abcdef01234567"

  Scenario: A superseded deploy's image is not marked tested
    Given the test context variables
    And the workspace holds the image by digest
    And the deploy was superseded
    When "mark-tested.sh" runs with the workspace
    Then it should succeed
    And gcloud should not have been called

  Scenario: Marking refuses to run without the deploy status
    Given the test context variables
    And the workspace holds the image by digest
    When "mark-tested.sh" runs with the workspace
    Then it should fail saying "deploy-status not found"
    And gcloud should not have been called

  Scenario: Marking refuses an unknown deploy status
    Given the test context variables
    And the workspace holds the image by digest
    And the deploy status is "skipped"
    When "mark-tested.sh" runs with the workspace
    Then it should fail saying "unknown deploy status"
    And gcloud should not have been called

  Scenario: Only an image pinned by digest is marked tested
    Given the test context variables
    And the test deploy went ahead
    And the workspace holds the image "us-central1-docker.pkg.dev/cl-cms-test/cl-cms/api:0123456789abcdef0123456789abcdef01234567"
    When "mark-tested.sh" runs with the workspace
    Then it should fail saying "must be pinned by digest"
    And gcloud should not have been called

  Scenario: crane is only installed when its checksum matches
    Given the prod context variables
    When "install-crane.sh" runs with the workspace
    Then it should fail saying "checksum"
    And the workspace should not contain "crane"
    And no temporary files should remain
