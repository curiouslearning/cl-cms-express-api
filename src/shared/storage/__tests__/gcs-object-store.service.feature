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

  Scenario: A put without options sends exactly the usual write stream options (spec 028)
    When I put the bytes "x" as "words/w1/audio.mp3" with the type "audio/mpeg"
    Then the last write stream options should be exactly content type "audio/mpeg" and not resumable

  Scenario: A create-only put sends the "no object yet" precondition and refuses an existing object (spec 028)
    When I put the bytes "first" as "words/w1/audio.mp3" with the type "audio/mpeg" only if absent
    Then the last write stream should carry the precondition ifGenerationMatch 0
    When I put the bytes "second" as "words/w1/audio.mp3" with the type "text/plain" only if absent
    Then the put should be refused because the object exists
    And reading "words/w1/audio.mp3" should give "first" typed "audio/mpeg"

  Scenario: Cache-Control is sent as object metadata and read back (spec 028)
    When I put the bytes "x" as "words/w1/audio.mp3" with the type "audio/mpeg" and Cache-Control "public, max-age=60"
    Then the last write stream should carry the metadata Cache-Control "public, max-age=60"
    And reading "words/w1/audio.mp3" should report Cache-Control "public, max-age=60"

  Scenario: A stream is uploaded and its size and MD5 reported (spec 028)
    When I put a stream of "hello" as "words/w1/audio.mp3" with the type "audio/mpeg"
    Then the put should report 5 bytes
    And the put should report the checksum "md5:5d41402abc4b2a76b9719d911017c592"
    And reading "words/w1/audio.mp3" should give "hello" typed "audio/mpeg"

  Scenario: A store built with its own key rule uses it (spec 028)
    Given a GCS object store over a fake bucket that accepts keys starting with "static/"
    When I put the bytes "x" as "static/Upper Case.png" with the type "image/png"
    Then reading "static/Upper Case.png" should give "x" typed "image/png"
    And putting the key "zips/a.zip" should be refused

  Scenario: A publish records the name of the content store it writes to (spec 032)
    Then the content target of the GCS bucket "cl-cms-test-content" should be "cl-cms-test-content"
    And the content target of the local directory "data/content" should be "local"

  Scenario: Listing a prefix answers the bucket's names under it, sorted (spec 035)
    When I put the bytes "b" as "static/packs/p1/files/b.png" with the type "image/png"
    And I put the bytes "m" as "static/packs/p1/manifest.json" with the type "application/json"
    And I put the bytes "o" as "static/packs/p10/manifest.json" with the type "application/json"
    Then listing "static/packs/p1/" should give "static/packs/p1/files/b.png, static/packs/p1/manifest.json"
    And the bucket should have been asked for the prefix "static/packs/p1/"
