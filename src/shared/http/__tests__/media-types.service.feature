Feature: Media content check (spec 019 T021; pictures since Git Issue #149)
  The first bytes of an uploaded audio file or picture must match the declared type, so a renamed or mislabelled file
  is refused with 415 and a clear message instead of being stored.

  Scenario Outline: A file whose first bytes match its declared type is accepted
    When I check <bytes> against "<type>"
    Then the check should pass

    Examples:
      | type       | bytes                             |
      | audio/mpeg | an ID3 tag                        |
      | audio/mpeg | an MP3 frame sync                 |
      | audio/wav  | a RIFF WAVE header                |
      | audio/ogg  | an OggS header                    |
      | audio/webm | an EBML header                    |
      | image/png  | a PNG signature                   |
      | image/jpeg | a JPEG signature                  |
      | image/webp | a RIFF WEBP header                |

  Scenario Outline: A file whose first bytes belong to another type is refused with 415
    When I check <bytes> against "<type>"
    Then the check should fail with 415 mentioning "<type>"

    Examples:
      | type       | bytes                  |
      | audio/mpeg | a RIFF WAVE header     |
      | audio/wav  | an OggS header         |
      | audio/wav  | a RIFF AVI header      |
      | audio/ogg  | an EBML header         |
      | audio/webm | an ID3 tag             |
      | audio/mpeg | plain text             |
      | audio/wav  | too few bytes          |
      | image/png  | a JPEG signature       |
      | image/jpeg | a PNG signature        |
      | image/webp | a RIFF WAVE header     |
      | image/png  | an HTML page           |
      | image/jpeg | plain text             |
      | image/webp | too few bytes          |
