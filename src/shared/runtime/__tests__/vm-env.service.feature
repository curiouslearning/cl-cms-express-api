Feature: The single-VM test stack's settings (spec 015)
  `deploy/test-vm.env.example` is the API's whole configuration on the VM (compose `env_file:`). It must only set
  variables the API reads, hold no secret, and load as the layout needs.

  Background:
    Given the VM env example "deploy/test-vm.env.example"

  Scenario: Only KEY=value lines and comments, only variables the API reads, no secret
    Then every line should be blank, a comment or KEY=value
    And every key should be a variable the API reads
    And it should not set "CORS_ORIGINS", "ALLOW_MOCK_AUTH", "FIREBASE_TENANT_ID" or "ENV_FILE"
    And its DATABASE_URL should carry no password

  Scenario: With its placeholders filled in and the password file mounted, it loads as the VM layout
    When it is loaded with its placeholders filled in and the password file holding "s3cret"
    Then the API should read
      | setting              | value                                  |
      | NODE_ENV             | production                             |
      | PORT                 | 3000                                   |
      | TRUST_PROXY          | 1                                      |
      | SHUTDOWN_TIMEOUT_MS  | 8000                                   |
      | DATA_SOURCE          | postgres                               |
      | OBJECT_STORE_DRIVER  | gcs                                    |
      | GCS_CMS_BUCKET       | example                                |
      | GCS_CONTENT_BUCKET   | example-content                        |
      | CONTENT_PUBLIC_BASE_URL | https://storage.googleapis.com/example-content/ |
      | PUBLIC_API_BASE      | https://example.sslip.io               |
      | AUTH_PROVIDER        | firebase                               |
      | CMS_DEPLOYMENT       | test                                   |
      | CORS_ORIGINS         |                                        |
    And the database should be "postgres:5432/cms" as "cms" with the password "s3cret" and a pool of 5
    And the Firebase settings should be project "cl-cms-test" with auth domain "cl-cms-test.firebaseapp.com" and no tenant
    And the app options should trust 1 proxy, mark cookies Secure and seed the test admins
