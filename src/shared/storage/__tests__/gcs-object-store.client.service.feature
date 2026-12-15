Feature: The GCS driver on the real @google-cloud/storage client (CLT-189)
  The fake bucket in gcs-object-store.service.feature stands in for the client. These scenarios run the driver on the
  real client's Storage, Bucket and File objects, with only its HTTP transport replaced by one that answers like the GCS
  JSON API, so they hold the driver to what the client actually does: in 8.3.0 the write stream it returns never emits
  `metadata`; the upload response is set on the File as its `metadata`.

  Background:
    Given a GCS object store on the real client over a fake GCS transport

  Scenario: Bytes are uploaded in one request and the put reports the MD5 of the upload response
    When I put the bytes "hello" as "words/w1/audio.mp3" with the type "audio/mpeg"
    Then the put should report 5 bytes and the checksum "md5:5d41402abc4b2a76b9719d911017c592"
    And the transport should hold "words/w1/audio.mp3" as "hello" typed "audio/mpeg", sent as one multipart upload

  Scenario: A file is streamed in one request and the put reports the MD5 of the upload response
    When I put a temporary file holding "a file body" as "graphemes/g1/image.png" with the type "image/png"
    Then the put should report 11 bytes and the checksum "md5:eb219637c5a6f4ca4d290c5dc744a64e"
    And the transport should hold "graphemes/g1/image.png" as "a file body" typed "image/png", sent as one multipart upload

  Scenario: An upload response without an MD5 fails the put clearly
    Given the transport leaves the MD5 out of upload responses
    Then putting the bytes "hello" as "words/w1/audio.mp3" should fail with "The storage upload response carried no MD5 checksum"
