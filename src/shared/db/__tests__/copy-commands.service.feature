Feature: The copy-export, copy-load and copy-verify commands (spec 084, contracts/copy-cli.md)

  Scenario Outline: The flags are parsed
    When I parse the "<command>" arguments "<args>"
    Then the parsed flags should be "<flags>"

    Examples:
      | command     | args                                                         | flags                                        |
      | copy-export | --out /tmp/b                                                 | out /tmp/b, exclude -, allow missing no, api base -      |
      | copy-export | --out /tmp/b --exclude-language qa --exclude-language zz --allow-missing | out /tmp/b, exclude qa zz, allow missing yes, api base - |
      | copy-load   | --bundle /tmp/b                                              | bundle /tmp/b, apply no, deployment -, buckets - -, api base -        |
      | copy-load   | --bundle /tmp/b --apply --deployment prod                    | bundle /tmp/b, apply yes, deployment prod, buckets - -, api base -    |
      | copy-load   | --bundle /tmp/b --uploads-bucket u --content-bucket c        | bundle /tmp/b, apply no, deployment -, buckets u c, api base -        |
      | copy-verify | --bundle /tmp/b                                              | bundle /tmp/b, api base -                    |
      | copy-verify | --bundle /tmp/b --api-base https://x.example.org/            | bundle /tmp/b, api base https://x.example.org |
      | copy-export | --out /tmp/b --api-base https://x.example.org                | out /tmp/b, exclude -, allow missing no, api base https://x.example.org |
      | copy-load   | --bundle /tmp/b --api-base https://x.example.org             | bundle /tmp/b, apply no, deployment -, buckets - -, api base https://x.example.org |

  Scenario Outline: Wrong flags are a usage error, exit code 2, with the usage line
    When I parse the "<command>" arguments "<args>"
    Then parsing should fail with exit code 2 naming "<message>"
    And parsing should fail naming "usage: db <command>"

    Examples:
      | command     | args                         | message                     |
      | copy-export |                              | --out                       |
      | copy-export | --out /tmp/b --force         | Unknown option '--force'    |
      | copy-export | --out /tmp/b extra           | Unexpected argument 'extra' |
      | copy-load   |                              | --bundle                    |
      | copy-load   | --bundle /tmp/b --apply=yes  | does not take an argument   |
      | copy-load   | --bundle /tmp/b --dry-run    | Unknown option '--dry-run'  |
      | copy-load   | --bundle /tmp/b --uploads-bucket | argument missing          |
      | copy-export | --out /tmp/b --api-base ftp://x  | --api-base                |
      | copy-verify | --bundle /tmp/b --apply      | Unknown option '--apply'    |

  Scenario Outline: --api-base takes no user name, password, query or fragment, as PUBLIC_API_BASE (Git Issue #105, third review of #108)
    When I parse the "<command>" arguments "<args>"
    Then parsing should fail with exit code 2 naming "--api-base"

    Examples:
      | command     | args                                                      |
      | copy-load   | --bundle /tmp/b --api-base https://admin:pw@x.example.org |
      | copy-verify | --bundle /tmp/b --api-base https://admin@x.example.org    |
      | copy-export | --out /tmp/b --api-base https://x.example.org/?token=1    |
      | copy-load   | --bundle /tmp/b --api-base https://x.example.org/#top     |

  Scenario: A refused --api-base never shows its user name or password (Git Issue #105, third review of #108)
    When I parse the "copy-load" arguments "--bundle /tmp/b --api-base https://admin:pw@x.example.org"
    Then parsing should fail with exit code 2 naming "https://***@x.example.org"
    And the parse failure should not mention "admin:pw"

  Scenario: The three commands are registered, none limited to local databases
    Then the db commands "copy-export, copy-load, copy-verify" should exist, not local-only, with the object store

  Scenario: Export, dry run, apply and verify through the commands
    Given a source database marked "test" at head "0033_ui_texts" and an empty target marked "prod" at the same head
    When I run "copy-export" on the source with "--out {bundle} --exclude-language qa --api-base https://test.example.org"
    Then the command should report "export:"
    When I run "copy-load" on the target with "--bundle {bundle} --deployment prod --uploads-bucket cms-prod-files --content-bucket cms-prod-content --api-base https://prod.example.org"
    Then the command should report "dry run: nothing was written"
    And the target should hold no row
    When I run "copy-load" on the target with "--bundle {bundle} --deployment prod --apply --uploads-bucket cms-prod-files --content-bucket cms-prod-content --api-base https://prod.example.org"
    Then the command should report "applied:"
    When I run "copy-verify" on the target with "--bundle {bundle} --api-base https://prod.example.org"
    Then the command should report "verify: ok"
    And the command should report "uploads store: gcs bucket cms-prod-files"

  Scenario: Verify that finds a difference exits 1 with the report
    Given a source database marked "test" at head "0033_ui_texts" and an empty target marked "prod" at the same head
    When I run "copy-export" on the source with "--out {bundle} --api-base https://test.example.org"
    And I run "copy-load" on the target with "--bundle {bundle} --deployment prod --apply --uploads-bucket cms-prod-files --content-bucket cms-prod-content --api-base https://prod.example.org"
    And the target uploads store loses "words/w-fr/audio.mp3"
    And I run "copy-verify" on the target with "--bundle {bundle} --api-base https://prod.example.org"
    Then the command should fail with exit code 1 naming "1 difference(s)"
    And the failure details should say "file uploads words/w-fr/audio.mp3: missing"

  Scenario Outline: A database whose schema is not at this image's head is refused
    Given a source database marked "test" at head "<head>" and an empty target marked "prod" at the same head
    When I run "copy-export" on the source with "--out {bundle} --api-base https://test.example.org"
    Then the command should fail with exit code <code> naming "<message>"

    Examples:
      | head    | code | message            |
      | unknown | 6    | does not know      |
      | pending | 7    | not at head        |

  Scenario: A wrong database is named as one before its schema head is checked (Git Issue #84 review)
    Given a source database marked "test" at head "pending" and an empty target marked "prod" at the same head
    When I run "copy-load" on the target with "--bundle {bundle} --deployment staging"
    Then the command should fail with exit code 5 naming "does not match the database's marker"

  Scenario: An unmarked target given --deployment may not be migrated yet (Git Issue #84 review of PR #102)
    Given a source database marked "test" at head "pending" and an empty target marked "none" at the same head
    When I run "copy-load" on the target with "--bundle {bundle} --deployment prod --uploads-bucket cms-prod-files --content-bucket cms-prod-content --api-base https://prod.example.org"
    Then the command should fail with exit code 5 naming "or not migrated yet"

  Scenario: On a marked target PUBLIC_API_BASE does not stand in for --api-base (Git Issue #105, review of #106)
    Given a source database marked "test" at head "0033_ui_texts" and an empty target marked "prod" at the same head
    When I run "copy-export" on the source with "--out {bundle} --api-base https://test.example.org"
    And I run "copy-load" on the target with "--bundle {bundle} --deployment prod --uploads-bucket cms-prod-files --content-bucket cms-prod-content" and PUBLIC_API_BASE "https://prod.example.org"
    Then the command should fail with exit code 2 naming "a marked target needs --api-base"
    When I run "copy-verify" on the target with "--bundle {bundle}" and PUBLIC_API_BASE "https://prod.example.org"
    Then the command should fail with exit code 2 naming "a marked target needs --api-base"

  Scenario: --api-base and the target's PUBLIC_API_BASE must agree, in the load and the verify (Git Issue #105, review nits)
    Given a source database marked "test" at head "0033_ui_texts" and an empty target marked "prod" at the same head
    When I run "copy-export" on the source with "--out {bundle} --api-base https://test.example.org"
    And I run "copy-load" on the target with "--bundle {bundle} --deployment prod --uploads-bucket cms-prod-files --content-bucket cms-prod-content --api-base https://prod.example.org" and PUBLIC_API_BASE "https://other.example.org"
    Then the command should fail with exit code 5 naming "--api-base https://prod.example.org is not the target's PUBLIC_API_BASE https://other.example.org"
    When I run "copy-verify" on the target with "--bundle {bundle} --api-base https://prod.example.org" and PUBLIC_API_BASE "https://other.example.org"
    Then the command should fail with exit code 5 naming "--api-base https://prod.example.org is not the target's PUBLIC_API_BASE https://other.example.org"
    When I run "copy-load" on the target with "--bundle {bundle} --deployment prod --uploads-bucket cms-prod-files --content-bucket cms-prod-content --api-base https://prod.example.org/" and PUBLIC_API_BASE "https://prod.example.org/"
    Then the command should report "dry run: nothing was written"

  Scenario: The export reads the schema head and the deployment marker inside its read snapshot (Git Issue #105, review of #106)
    Given a source database marked "test" at head "0033_ui_texts" and an empty target marked "prod" at the same head
    When I run "copy-export" on the source with "--out {bundle} --api-base https://test.example.org"
    Then the command should report "export:"
    And the source's schema head and deployment marker should have been read inside the read snapshot
