Feature: What a publish would change for app users (spec 036, CLT-220)
  The preview compares the files a publish would write with the live revision's stored files, on their parsed JSON:
  languages by code, apps by id. Each table row is one app of a language, in display order. The files to publish carry
  revision 2 and a later publish time than the live ones (revision 1): neither is ever a change.

  Background:
    Given the live files publish:
      | lang | app  | title     | langPack | enginePack |
      | en   | ftm  | Feed      | l-en-1   | e-ftm-1    |
      | es   | ftm  | Alimenta  | l-es-1   | e-ftm-1    |
      | es   | crwp | Leer      | l-es-c1  | e-crwp-1   |

  Scenario: Never published: every language and app is added (AC3)
    Given nothing was published
    When the files to publish are:
      | lang | app | title | langPack | enginePack |
      | es   | ftm | Alimenta | l-es-1 | e-ftm-1  |
    Then the changes should be:
      """
      [{ "langCode": "es", "change": "added", "reason": null, "fields": [], "order": null,
         "apps": [{ "appId": "ftm::es", "title": "Alimenta", "change": "added", "titleChange": null, "packs": [], "fields": [] }] }]
      """

  Scenario: The same content is no change, whatever the revision and the time (AC3)
    When the files to publish are the live ones
    Then there should be no change

  Scenario: A language is added (AC2)
    When the files to publish are:
      | lang | app  | title    | langPack | enginePack |
      | bn   | ftm  | Khawao   | l-bn-1   | e-ftm-1    |
      | en   | ftm  | Feed     | l-en-1   | e-ftm-1    |
      | es   | ftm  | Alimenta | l-es-1   | e-ftm-1    |
      | es   | crwp | Leer     | l-es-c1  | e-crwp-1   |
    Then the changes should be:
      """
      [{ "langCode": "bn", "change": "added", "reason": null, "fields": [], "order": null,
         "apps": [{ "appId": "ftm::bn", "title": "Khawao", "change": "added", "titleChange": null, "packs": [], "fields": [] }] }]
      """

  Scenario: A language is dropped, with its apps (AC2)
    When the files to publish are:
      | lang | app  | title    | langPack | enginePack |
      | es   | ftm  | Alimenta | l-es-1   | e-ftm-1    |
      | es   | crwp | Leer     | l-es-c1  | e-crwp-1   |
    Then the changes should be:
      """
      [{ "langCode": "en", "change": "dropped", "reason": null, "fields": [], "order": null,
         "apps": [{ "appId": "ftm::en", "title": "Feed", "change": "dropped", "titleChange": null, "packs": [], "fields": [] }] }]
      """

  Scenario: An app is added and another dropped (AC2)
    When the files to publish are:
      | lang | app  | title    | langPack | enginePack |
      | en   | ftm  | Feed     | l-en-1   | e-ftm-1    |
      | en   | crwp | Read     | l-en-c1  | e-crwp-1   |
      | es   | crwp | Leer     | l-es-c1  | e-crwp-1   |
    Then the changes should be:
      """
      [{ "langCode": "en", "change": "changed", "reason": null, "fields": [], "order": null,
         "apps": [{ "appId": "crwp::en", "title": "Read", "change": "added", "titleChange": null, "packs": [], "fields": [] }] },
       { "langCode": "es", "change": "changed", "reason": null, "fields": [], "order": null,
         "apps": [{ "appId": "ftm::es", "title": "Alimenta", "change": "dropped", "titleChange": null, "packs": [], "fields": [] }] }]
      """

  Scenario: A title changes (AC2)
    When the files to publish are:
      | lang | app  | title       | langPack | enginePack |
      | en   | ftm  | Feed        | l-en-1   | e-ftm-1    |
      | es   | ftm  | Alimentalo  | l-es-1   | e-ftm-1    |
      | es   | crwp | Leer        | l-es-c1  | e-crwp-1   |
    Then the changes should be:
      """
      [{ "langCode": "es", "change": "changed", "reason": null, "fields": [], "order": null,
         "apps": [{ "appId": "ftm::es", "title": "Alimentalo", "change": "changed",
                    "titleChange": { "from": "Alimenta", "to": "Alimentalo" }, "packs": [], "fields": [] }] }]
      """

  Scenario: The order of a language's apps changes (AC2)
    When the files to publish are:
      | lang | app  | title    | langPack | enginePack |
      | en   | ftm  | Feed     | l-en-1   | e-ftm-1    |
      | es   | crwp | Leer     | l-es-c1  | e-crwp-1   |
      | es   | ftm  | Alimenta | l-es-1   | e-ftm-1    |
    Then the changes should be:
      """
      [{ "langCode": "es", "change": "changed", "reason": null, "fields": [], "apps": [],
         "order": { "from": ["ftm::es", "crwp::es"], "to": ["crwp::es", "ftm::es"] } }]
      """

  Scenario: A pack version changes (AC2)
    The icon comes with the language pack, so a new language pack also changes the icon.
    When the files to publish are:
      | lang | app  | title    | langPack | enginePack |
      | en   | ftm  | Feed     | l-en-2   | e-ftm-2    |
      | es   | ftm  | Alimenta | l-es-1   | e-ftm-2    |
      | es   | crwp | Leer     | l-es-c1  | e-crwp-1   |
    Then the changes should be:
      """
      [{ "langCode": "en", "change": "changed", "reason": null, "fields": [], "order": null,
         "apps": [{ "appId": "ftm::en", "title": "Feed", "change": "changed", "titleChange": null, "fields": ["icon"],
                    "packs": [{ "kind": "engine", "from": { "id": "e-ftm-1", "version": null }, "to": { "id": "e-ftm-2", "version": null } },
                              { "kind": "lang", "from": { "id": "l-en-1", "version": null }, "to": { "id": "l-en-2", "version": null } }] }] },
       { "langCode": "es", "change": "changed", "reason": null, "fields": [], "order": null,
         "apps": [{ "appId": "ftm::es", "title": "Alimenta", "change": "changed", "titleChange": null, "fields": [],
                    "packs": [{ "kind": "engine", "from": { "id": "e-ftm-1", "version": null }, "to": { "id": "e-ftm-2", "version": null } }] }] }]
      """

  Scenario: Another app field or a language field changes (I5)
    When the files to publish are:
      | lang | app  | title    | langPack | enginePack | url                 | langName |
      | en   | ftm  | Feed     | l-en-1   | e-ftm-1    | https://new.example | English  |
      | es   | ftm  | Alimenta | l-es-1   | e-ftm-1    |                     | Spanish  |
      | es   | crwp | Leer     | l-es-c1  | e-crwp-1   |                     | Spanish  |
    Then the changes should be:
      """
      [{ "langCode": "en", "change": "changed", "reason": null, "fields": ["name"], "order": null,
         "apps": [{ "appId": "ftm::en", "title": "Feed", "change": "changed", "titleChange": null, "packs": [], "fields": ["url"] }] },
       { "langCode": "es", "change": "changed", "reason": null, "fields": ["name"], "order": null, "apps": [] }]
      """

  Scenario: A language's asset set changes (I5)
    When the files to publish are the live ones with an asset added to "es"
    Then the changes should be:
      """
      [{ "langCode": "es", "change": "changed", "reason": null, "fields": ["assets"], "order": null, "apps": [] }]
      """
