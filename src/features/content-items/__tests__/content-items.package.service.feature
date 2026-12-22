Feature: An engine or book ZIP's requirements file is read before the ZIP is stored (CLT-129 POC)
  The object store may move an upload's temporary file (the local store renames it when it can). So the requirements
  feature reads the ZIP's asset-requirements.json while the upload is still in its temporary file, saves it once the
  upload is recorded, and the upload's answer says what became of it.

  Background:
    Given an upload service whose object store moves the uploaded file

  Scenario: The file is read before the store moves the upload, and the answer carries the outcome
    When an editor uploads an engine ZIP for "ftm"
    Then the requirements file should have been read while the upload was still there
    And the upload's answer should say the requirements were "saved" as version 7

  Scenario: A language pack's upload says nothing about requirements
    When an editor uploads a language pack for "ftm" in "en"
    Then the upload's answer should say nothing about requirements
    And the upload's answer should say nothing about a schema

  Scenario: An engine ZIP's schema file is read before the store moves the upload, with the new version's id (Git Issue #119)
    When an editor uploads an engine ZIP for "ftm"
    Then the schema file should have been read while the upload was still there, for the new version's id
    And the upload's answer should say the schema was "proposed" for app "app-1"

  Scenario: A book ZIP's upload says nothing about a schema (Git Issue #119)
    When an editor uploads a book ZIP for "crwp" book "my-family"
    Then the upload's answer should say nothing about a schema
