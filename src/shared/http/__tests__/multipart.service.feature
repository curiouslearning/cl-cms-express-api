Feature: Streaming multipart uploads
  Uploads are parsed as they arrive: files stream to temporary files with per-field size limits.

  Scenario: Fields and files are parsed and files land on disk
    When I upload the field "kind" = "lang" and a 5-byte file "file" named "pack.zip"
    Then the response status should be 200
    And the parsed field "kind" should be "lang"
    And the parsed file "file" should be 5 bytes named "pack.zip" on disk while the handler runs

  Scenario: A file over its limit is refused with 413 and leaves no temporary file
    When I upload a 2048-byte file "file" with a limit of 1024 bytes
    Then the response status should be 413
    And the error code should be "PAYLOAD_TOO_LARGE"
    And no temporary upload files should remain

  Scenario: A non-multipart body is refused with 415
    When I send a JSON body to the upload handler
    Then the response status should be 415
    And the error code should be "UNSUPPORTED_MEDIA_TYPE"

  Scenario: A file field that is not expected is refused
    When I upload a 5-byte file "surprise" named "x.bin"
    Then the response status should be 400
    And no temporary upload files should remain

  Scenario: A text field holding NUL is refused with 400, naming the field, and leaves no temporary file (Git Issue #149)
    When I upload the field "versionNotes" holding a NUL and a 5-byte file "file" named "pack.zip"
    Then the response status should be 400
    And the error should be the body's NUL refusal naming "versionNotes" with "Must not contain the NUL character (U+0000)"
    And no temporary upload files should remain

  Scenario: A file name holding NUL is refused with 400, naming the file's field (Git Issue #149)
    When I upload a 5-byte file "file" whose file name holds a NUL
    Then the response status should be 400
    And the error should be the body's NUL refusal naming "file" with "A file name must not contain the NUL character (U+0000)"
    And no temporary upload files should remain

  Scenario: Temporary files are removed after the handler
    When I upload the field "kind" = "lang" and a 5-byte file "file" named "pack.zip"
    Then no temporary upload files should remain
