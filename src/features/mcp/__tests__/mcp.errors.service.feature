Feature: callTool checks permission, validates input, maps errors and logs writes

  Scenario: A permitted tool runs and returns its result
    Given a registered tool "a_read" that requires "read" and echoes its input
    When an "upload" token owned by an "admin" calls "a_read" with {"text":"hi"}
    Then the call should succeed with {"echoed":{"text":"hi"}}

  Scenario: A tool the token may not call is FORBIDDEN, and a name that does not exist looks the same
    Given a registered tool "a_edit" that requires "edit" and echoes its input
    When an "upload" token owned by an "admin" calls "a_edit" with {}
    Then the call should fail with "FORBIDDEN"
    And I remember the failure message
    When an "upload" token owned by an "admin" calls "no_such_tool" with {}
    Then the call should fail with "FORBIDDEN"
    And the failure message should be the one I remembered
    And the failure message should not contain "a_edit"

  Scenario: A demoted owner's edit token cannot call an edit tool
    Given a registered tool "a_edit" that requires "edit" and echoes its input
    When an "edit" token owned by a "contributor" calls "a_edit" with {}
    Then the call should fail with "FORBIDDEN"

  Scenario: An unknown name is NOT_FOUND for a caller that can call every tool
    Given a registered tool "a_edit" that requires "edit" and echoes its input
    When an "edit" token owned by an "admin" calls "no_such_tool" with {}
    Then the call should fail with "NOT_FOUND"

  Scenario: An admin tool runs for an admin's edit token and is FORBIDDEN to a user's, like a name that does not exist (Git Issue #113)
    Given a registered tool "a_admin" that requires "admin" and echoes its input
    When an "edit" token owned by an "admin" calls "a_admin" with {"text":"hi"}
    Then the call should succeed with {"echoed":{"text":"hi"}}
    When an "edit" token owned by a "user" calls "a_admin" with {}
    Then the call should fail with "FORBIDDEN"
    And I remember the failure message
    When an "edit" token owned by a "user" calls "no_such_tool" with {}
    Then the call should fail with "FORBIDDEN"
    And the failure message should be the one I remembered
    When an "upload" token owned by an "admin" calls "a_admin" with {}
    Then the call should fail with "FORBIDDEN"

  Scenario: Invalid input is VALIDATION with the Zod issues, and the handler never runs
    Given a registered tool "a_strict" that requires "read" and counts its calls
    When an "upload" token owned by an "admin" calls "a_strict" with {"text":42,"extra":true}
    Then the call should fail with "VALIDATION"
    And the failure details should list a path and a message for each issue
    And the handler should have run 0 times

  Scenario Outline: A thrown error maps to a tool error code with its message and a next-step hint
    Given a registered tool "a_edit" that requires "edit" whose handler throws a <error>
    When an "edit" token owned by an "admin" calls "a_edit" with {}
    Then the call should fail with "<code>"
    And the failure message should start with "<message>"
    And the failure message should end with a hint sentence

    Examples:
      | error                     | code       | message                          |
      | ValidationError           | VALIDATION | Bad value                        |
      | BadRequestError           | VALIDATION | Bad value                        |
      | UnsupportedMediaTypeError | VALIDATION | Bad value                        |
      | PayloadTooLargeError      | VALIDATION | Bad value                        |
      | NotFoundError             | NOT_FOUND  | Bad value                        |
      | ConflictError             | CONFLICT   | Bad value                        |
      | CodedConflictError        | CONFLICT   | Bad value                        |
      | ReferencedError           | REFERENCED | This asset is used by 2 contents |
      | ForbiddenError            | FORBIDDEN  | Bad value                        |
      | UnauthorizedError         | FORBIDDEN  | Bad value                        |

  Scenario: A referenced error keeps its usage count
    Given a registered tool "a_edit" that requires "edit" whose handler throws a ReferencedError
    When an "edit" token owned by an "admin" calls "a_edit" with {}
    Then the failure details should be {"contentCount":2}

  Scenario Outline: Anything that is not a mapped application error is INTERNAL with a fixed message
    Given a registered tool "a_edit" that requires "edit" whose handler throws a <error>
    When an "edit" token owned by an "admin" calls "a_edit" with {}
    Then the call should fail with "INTERNAL"
    And the failure message should not contain "secret cause"
    And the cause should be logged at error level with the tool "a_edit" and the token id

    Examples:
      | error                |
      | plain Error          |
      | UnprocessableEntityError |

  Scenario: A write call logs one line with the touched asset ids and no input
    Given a registered tool "a_edit" that requires "edit" and touches the assets "id-1" and "id-2"
    When an "edit" token owned by an "admin" calls "a_edit" with {"text":"crmcp_abcdef0123456789 admin@example.org"}
    Then there should be exactly 1 "mcp tool write" log line
    And the write log line should have tool "a_edit", the token id, assetIds "id-1,id-2" and ok true
    And the write log line should not contain the input, the owner's email or a crmcp_ token

  Scenario: A failed write call is logged with ok false
    Given a registered tool "a_edit" that requires "edit" whose handler throws a ConflictError
    When an "edit" token owned by an "admin" calls "a_edit" with {}
    Then there should be exactly 1 "mcp tool write" log line
    And the write log line should have tool "a_edit", the token id, assetIds "" and ok false

  Scenario: A write call refused for invalid input is logged with ok false
    Given a registered tool "a_edit" that requires "edit" and echoes its input
    When an "edit" token owned by an "admin" calls "a_edit" with {"text":1}
    Then there should be exactly 1 "mcp tool write" log line
    And the write log line should have tool "a_edit", the token id, assetIds "" and ok false

  Scenario: A read call and a refused call are not logged as writes
    Given a registered tool "a_read" that requires "read" and echoes its input
    And a registered tool "a_edit" that requires "edit" and echoes its input
    When an "edit" token owned by an "admin" calls "a_read" with {}
    And an "upload" token owned by an "admin" calls "a_edit" with {}
    Then there should be exactly 0 "mcp tool write" log line

  Scenario: A handler result that does not match the output schema is INTERNAL and logged
    Given a registered tool "a_bad" that requires "read" and returns the wrong shape
    When an "upload" token owned by an "admin" calls "a_bad" with {}
    Then the call should fail with "INTERNAL"
    And the failure message should not contain "secret-value"
    And the output mismatch should be logged at error level with the tool "a_bad", the token id and the issue paths
    And the log line should not contain "secret-value"

  Scenario: Fields the output schema does not declare are stripped from the result
    Given a registered tool "a_extra" that requires "read" and returns an extra internal field
    When an "upload" token owned by an "admin" calls "a_extra" with {}
    Then the call should succeed with {"name":"kitabu"}

  Scenario: A write whose output does not match is logged with ok false
    Given a registered tool "a_bad_edit" that requires "edit" and returns the wrong shape
    When an "edit" token owned by an "admin" calls "a_bad_edit" with {}
    Then there should be exactly 1 "mcp tool write" log line
    And the write log line should have tool "a_bad_edit", the token id, assetIds "" and ok false

  Scenario: A Zod error thrown inside a handler is a server bug, INTERNAL and logged
    Given a registered tool "a_zod" that requires "edit" whose handler throws a ZodError
    When an "edit" token owned by an "admin" calls "a_zod" with {}
    Then the call should fail with "INTERNAL"
    And the failure message should not contain "secret cause"
    And the cause should be logged at error level with the tool "a_zod" and the token id

  Scenario: Every tool that is not read-only is logged as a write, an upload tool included
    Given a registered tool "a_upload" that requires "upload" and touches the assets "id-1" and "id-2"
    When an "upload" token owned by an "admin" calls "a_upload" with {}
    Then there should be exactly 1 "mcp tool write" log line
    And the write log line should have tool "a_upload", the token id, assetIds "id-1,id-2" and ok true

  Scenario: A denied write attempt logs one warning with the tool, the token id and the reason
    Given a registered tool "a_edit" that requires "edit" and echoes its input
    When an "upload" token owned by an "admin" calls "a_edit" with {}
    Then the call should fail with "FORBIDDEN"
    And there should be exactly 1 "mcp tool denied" warning with tool "a_edit", the token id and the reason "forbidden"
    And there should be exactly 0 "mcp tool write" log line

  Scenario: An unknown tool name is logged as denied too, whoever asks
    Given a registered tool "a_edit" that requires "edit" and echoes its input
    When an "edit" token owned by an "admin" calls "no_such_tool" with {}
    Then there should be exactly 1 "mcp tool denied" warning with tool "no_such_tool", the token id and the reason "unknown tool"
    When an "upload" token owned by an "admin" calls "other_missing" with {}
    Then there should be exactly 2 "mcp tool denied" warnings
    And the last denied warning should have the tool "other_missing"

  Scenario: A read call is not logged as denied or as a write
    Given a registered tool "a_read" that requires "read" and echoes its input
    When an "upload" token owned by an "admin" calls "a_read" with {}
    Then there should be exactly 0 "mcp tool denied" warnings
    And there should be exactly 0 "mcp tool write" log line

  Scenario: A database error is logged by name and code, never by its message
    Given a registered tool "a_db" that requires "read" whose handler throws a database error
    When an "edit" token owned by an "admin" calls "a_db" with {}
    Then the call should fail with "INTERNAL"
    And the error should be logged with its name "DrizzleQueryError" and code "23505"
    And no log line should contain "alice@example.org"

  Scenario: The name of an unknown tool is logged only when it is shaped like a tool name
    When an "edit" token owned by an "admin" calls "No Such Tool; drop table" with {}
    Then there should be exactly 1 "mcp tool denied" warning with tool "<invalid>", the token id and the reason "unknown tool"
    When an "edit" token owned by an "admin" calls "alice@example.org" with {}
    Then there should be exactly 2 "mcp tool denied" warnings
    And the last denied warning should have the tool "<invalid>"

  Scenario: A write call can record a named subject, logged next to the asset ids (spec 022)
    Given a registered tool "a_edit" that requires "edit" and records [[["de"],"languageCode"]]
    When an "edit" token owned by an "admin" calls "a_edit" with {"text":"crmcp_abcdef0123456789 admin@example.org"}
    Then there should be exactly 1 "mcp tool write" log line
    And the write log line should have tool "a_edit", the token id, assetIds "" and ok true
    And the write log line should have the field "languageCode" equal to "de"
    And the write log line should not contain the input or the owner's email

  Scenario: Several values of one subject are logged as a list, asset ids alongside
    Given a registered tool "a_edit" that requires "edit" and records [[["id-1"]],[["a"],"languageCode"],[["b"],"languageCode"]]
    When an "edit" token owned by an "admin" calls "a_edit" with {}
    Then the write log line should have tool "a_edit", the token id, assetIds "id-1" and ok true
    And the write log line should have the field "languageCode" equal to ["a","b"]

  Scenario: A snapshot id is still logged as one string, as before
    Given a registered tool "a_edit" that requires "edit" and records [[["snap-1"],"snapshotId"]]
    When an "edit" token owned by an "admin" calls "a_edit" with {}
    Then the write log line should have tool "a_edit", the token id, assetIds "" and ok true
    And the write log line should have the field "snapshotId" equal to "snap-1"

  Scenario: A subject recorded before the handler fails is logged with ok false
    Given a registered tool "a_edit" that requires "edit" and records [[["de"],"languageCode"]] then throws a ConflictError
    When an "edit" token owned by an "admin" calls "a_edit" with {}
    Then the call should fail with "CONFLICT"
    And the write log line should have tool "a_edit", the token id, assetIds "" and ok false
    And the write log line should have the field "languageCode" equal to "de"

  Scenario: An engine and a book are logged by their slugs (CLT-159, PIN P4)
    Given a registered tool "a_edit" that requires "edit" and records [[["crwp"],"engineSlug"],[["the-dog"],"coreSlug"]]
    When an "edit" token owned by an "admin" calls "a_edit" with {}
    Then the write log line should have tool "a_edit", the token id, assetIds "" and ok true
    And the write log line should have the field "engineSlug" equal to "crwp"
    And the write log line should have the field "coreSlug" equal to "the-dog"

  Scenario: A language app is logged by its key (CLT-236): a subject may be named ...Key too
    Given a registered tool "a_edit" that requires "edit" and records [[["en"],"languageCode"],[["crwp:the-cat"],"appKey"]]
    When an "edit" token owned by an "admin" calls "a_edit" with {}
    Then the write log line should have tool "a_edit", the token id, assetIds "" and ok true
    And the write log line should have the field "languageCode" equal to "en"
    And the write log line should have the field "appKey" equal to "crwp:the-cat"

  Scenario Outline: A subject field "<field>" (not named ...Id, ...Code or ...Slug, or reserved) is a server bug
    Given a registered tool "a_edit" that requires "edit" and records [[["x"],"<field>"]]
    When an "edit" token owned by an "admin" calls "a_edit" with {}
    Then the call should fail with "INTERNAL"
    And the error log line should have the tool "a_edit", the token id and mention "is not a write-log subject field"
    And the write log line should not have the field "<field>"

    Examples:
      | field    |
      | tokenId  |
      | email    |
      | msg      |
      | Bad-Code |
      | slug     |
      | Bad-Slug |
      | key      |
      | Bad-Key  |
      | ownerKey |

  Scenario: An error can carry its own next step in place of the code's generic hint (spec 022 T008)
    Given a registered tool "a_edit" that requires "edit" whose handler throws a ConflictError with its own next step
    When an "edit" token owned by an "admin" calls "a_edit" with {}
    Then the call should fail with "CONFLICT"
    And the failure message should be "Bad value. Use the other tool instead."
    And the failure details should be {"kept":true}

  Scenario: An error can carry no next step at all, when its reason already says what to do
    Given a registered tool "a_edit" that requires "edit" whose handler throws a ForbiddenError with no next step
    When an "edit" token owned by an "admin" calls "a_edit" with {}
    Then the call should fail with "FORBIDDEN"
    And the failure message should be "Only a person can do this."

  Scenario: A write call that succeeds is reported to the write port with its tool, its caller and every id it touched, before it answers (Git Issue #118)
    Given a registered tool "a_edit" that requires "edit" and records [[["id-1"]],[["de"],"languageCode"]]
    When an "edit" token owned by an "admin" calls "a_edit" with {"text":"crmcp_abcdef0123456789"}
    Then the write port should have been told once: tool "a_edit", the token's owner, the token's id and the ids "id-1,de"
    And the write port should have finished before the call answered

  Scenario: A failed write, a refused input, a read and a forbidden call are not reported to the write port (Git Issue #118)
    Given a registered tool "a_fail" that requires "edit" whose handler throws a ConflictError
    And a registered tool "a_edit" that requires "edit" and echoes its input
    And a registered tool "a_read" that requires "read" and echoes its input
    When an "edit" token owned by an "admin" calls "a_fail" with {}
    And an "edit" token owned by an "admin" calls "a_edit" with {"text":1}
    And an "edit" token owned by an "admin" calls "a_read" with {}
    And an "upload" token owned by an "admin" calls "a_edit" with {}
    Then the write port should not have been told
