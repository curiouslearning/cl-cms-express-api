Feature: Object store drivers (spec 009)
  OBJECT_STORE_DRIVER chooses where files live: `local` (a directory) or `gcs` (a Google Cloud Storage bucket with
  Application Default Credentials). The GCS driver is tested against a fake bucket; real GCS is never called.

  Background:
    Given a GCS object store over a fake bucket

  Scenario: Bytes are stored with their content type and read back
    When I put the bytes "hello" as "words/w1/audio.mp3" with the type "audio/mpeg"
    Then the put should report 5 bytes
    And reading "words/w1/audio.mp3" should give "hello" typed "audio/mpeg"
    And the bucket should hold "words/w1/audio.mp3" uploaded as one non-resumable stream

  Scenario: A file is streamed into the bucket
    When I put a temporary file holding "a file body" as "graphemes/g1/image.png" with the type "image/png"
    Then the put should report 11 bytes
    And reading "graphemes/g1/image.png" should give "a file body" typed "image/png"

  Scenario: A put reports the MD5 of the upload response without reading the object back (spec 019)
    When I put the bytes "hello" as "words/w1/audio.mp3" with the type "audio/mpeg"
    Then the put should report the checksum "md5:5d41402abc4b2a76b9719d911017c592"
    And no object should have been downloaded
    When I put a temporary file holding "hello" as "words/w2/audio.mp3" with the type "audio/mpeg"
    Then the put should report the checksum "md5:5d41402abc4b2a76b9719d911017c592"
    And no object should have been downloaded

  Scenario: A missing object reads as absent
    Then reading "words/none/audio.mp3" should give nothing
    And "words/none/audio.mp3" should not exist

  Scenario: Exists and an idempotent delete
    When I put the bytes "x" as "words/w1/audio.ogg" with the type "audio/ogg"
    Then "words/w1/audio.ogg" should exist
    When I delete "words/w1/audio.ogg"
    And I delete "words/w1/audio.ogg"
    Then "words/w1/audio.ogg" should not exist

  Scenario: An object without a content type reads as octet-stream
    Given the bucket holds "words/w2/audio.mp3" with no content type
    Then reading "words/w2/audio.mp3" should give "raw" typed "application/octet-stream"

  Scenario: Errors other than "not found" are not hidden
    Given the bucket fails reads with code 403
    Then reading "words/w1/audio.mp3" should fail

  Scenario: Keys are checked before the bucket is used
    Then putting the key "../escape" should be refused

  Scenario: The configuration chooses the driver
    Then the configuration "OBJECT_STORE_DRIVER=gcs, GCS_CMS_BUCKET=cms-files" should open the bucket "cms-files"
    And the configuration "OBJECT_STORE_DIR=tmp-objects" should use the local directory "tmp-objects"
    And the configuration "OBJECT_STORE_DRIVER=gcs" should be refused naming "GCS_CMS_BUCKET"
    And the configuration "OBJECT_STORE_DRIVER=gcs, GCS_CMS_BUCKET=" should be refused naming "GCS_CMS_BUCKET"

  Scenario: The local driver writes seed objects; the GCS driver never does
    Then a local store opened with a seed should hold it
    And a GCS store opened with a seed should not write it
