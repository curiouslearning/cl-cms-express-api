---
id: parent-app-contract
title: Reading the published content (Manifest v2) - contract for the parent app
version: 1.3
updated: 2026-12-19
---

# Reading the published content (Manifest v2): contract for the parent app

**Version 1.3 · 2026-12-19** · Companion to the **Curious Learning game developer specification**
(`game-developer-spec`, section 11.8) · Public copy: `GET /api/public/developer-spec/parent-app-contract` · MCP tool:
`developer_spec_get` with `{ "id": "parent-app-contract" }`

This page is for the people who build the parent app (Curious Reader). It says which files the CMS publishes, how to
read them, how to check that a download is complete, and how to notice a new publish without downloading again what
has not changed. Everything here is taken from the CMS code that writes the files. The sample files shown here are
produced by that same code, and a test in the CMS fails when they stop matching it.

Key words **MUST**, **SHOULD** and **MAY** have their usual meaning. Statements marked **Recommended** are advice, not
part of the contract.

---

## 1. Words used here

- **Bucket base URL**: the address of the content storage for one environment (test or production). Every path on this
  page is relative to it. No published file contains it, so the same files work in every environment.
- **Publish**: a staff action in the CMS. It writes the files in sections 3 and 4.
- **Revision**: the number of one publish (or rollback). It only goes up. Every attempt takes a number, even one
  that fails, so numbers can be skipped: never expect the next revision to be the last one plus 1.
- **Pack**: a set of files uploaded together, such as a game's code. Each upload makes a new pack with a new **pack
  id**. A pack never changes after it is stored.
- **App**: one game (or one book of the book player) in one language. It is made of two or three packs.
- **App id**: the text that names an app, for example `ftm::en` (section 5).
- **Language manifest**: staff's list, in the CMS, of the apps of one language, in display order, with the version of
  each pack every app uses (its **pinned** versions). Each language file (section 4) is made from that language's
  manifest: it lists the manifest's apps that are switched on and have every part they need, each with the packs the
  manifest pins. A new upload changes no published file until staff add its game to the manifest or move a pin to it.
  The CMS also keeps other manifests (for a study or a pilot); they are not published in this version. A language
  manifest is not a pack's `manifest.json` (section 7), and the files do not name it.
- **Manifest state**: each manifest is in **Development** (staff are working on it), **QA** (frozen, being tested) or
  **Production** (published). Only a language manifest in QA or Production is ever written to the files in sections 3
  and 4, and only by a Publish; one in Development never is. A QA build can read a manifest in QA earlier, from the
  QA location (section 17).

## 2. The files at a glance

| Path (relative to the bucket base URL) | What it is | Written by |
|---|---|---|
| `static/v2/index.json` | The language list: every published language | Publish |
| `static/v2/languages/<code>.json` | One language: its apps, in display order | Publish |
| `static/packs/<packId>/manifest.json` | The file list of one pack, with sizes and checksums | Upload |
| `static/packs/<packId>/files/<path>` | One file of a pack | Upload |
| `static/icons/<packId>.png` | An app's icon (named after the app's language pack) | Upload |

- A `<path>` inside a pack may contain upper case, spaces and non-ASCII letters. Percent-encode each path segment when
  you build a URL; never encode the `/` between segments.
- The old files (`static/manifests/…`, `static/manifest.json`) are a different format. This page does not describe them.

**Recommended reading order**: the language list, then the file of each language the user needs, then the pack
manifests of the apps to install, then the pack files and the icons.

## 3. The language list: `static/v2/index.json`

<!-- sample: static/v2/index.json -->
```json
{
  "schemaVersion": 2,
  "revision": 1,
  "publishedAt": "2026-11-20T09:30:00.000Z",
  "languages": [
    {
      "code": "en",
      "name": "English",
      "nativeName": "English",
      "englishName": "English",
      "script": "Latin",
      "direction": "ltr",
      "appCount": 2
    },
    {
      "code": "fr",
      "name": "French",
      "nativeName": "Français",
      "englishName": "French",
      "script": "Latin",
      "direction": "ltr",
      "appCount": 1
    },
    {
      "code": "es",
      "name": "Spanish",
      "nativeName": "Español",
      "englishName": "Spanish",
      "script": "Latin",
      "direction": "ltr",
      "appCount": 1
    },
    {
      "code": "sw",
      "name": "Swahili",
      "nativeName": "Kiswahili",
      "englishName": "Swahili",
      "script": "Latin",
      "direction": "ltr",
      "appCount": 1
    }
  ]
}
```

| Field | Meaning |
|---|---|
| `schemaVersion` | Always `2` for this format (section 10). |
| `revision` | The number of the publish that wrote this file (an integer, 1 or more). |
| `publishedAt` | When that publish started, in UTC, for example `2026-11-20T09:30:00.000Z`. |
| `languages[].code` | The language code: lower-case letters, digits and hyphens. It names the language's file. It is the CMS's own slug (for example `haitian-creole`), not an ISO 639 or BCP 47 tag: never match it to the device's locale. |
| `name`, `nativeName`, `englishName` | The display name, the name in the language itself, and the name in English. |
| `script`, `direction` | The writing system, and `ltr` or `rtl`. |
| `appCount` | How many apps the language's file listed when this index was written (1 or more). Informational: count `apps[]` yourself (section 9.2). |

- A language is listed only when staff have made it active **and** it has at least one app ready to ship.
- The list is sorted by `englishName`, ignoring upper/lower case and accents, then by `code` (by UTF-16 code units).
  Show it in this order or sort it yourself; do not rely on any other order.
- Language data (names, script, direction) is only in this file, not in the language files.

## 4. One file per language: `static/v2/languages/<code>.json`

<!-- sample: static/v2/languages/en.json -->
```json
{
  "schemaVersion": 2,
  "revision": 1,
  "langCode": "en",
  "apps": [
    {
      "id": "ftm::en",
      "engine": "ftm",
      "book": null,
      "title": "Feed The Monster (English)",
      "url": "https://apps.curiouslearning.org/ftm/?cr_lang=en",
      "orientation": "landscape",
      "userType": "child",
      "cacheable": true,
      "icon": {
        "path": "static/icons/c0000000-0000-4000-8000-000000000012.png",
        "size": 99,
        "sha256": "002500c1c7c87d07fbaa5a88a9279fc03efcac06ba5f60c5cc53a2312c125673"
      },
      "packs": [
        {
          "kind": "engine",
          "id": "c0000000-0000-4000-8000-000000000002",
          "size": 941
        },
        {
          "kind": "lang",
          "id": "c0000000-0000-4000-8000-000000000012",
          "size": 59
        }
      ]
    },
    {
      "id": "crwp:the-cat::en",
      "engine": "crwp",
      "book": "the-cat",
      "title": "The Cat",
      "url": "https://apps.curiouslearning.org/crwp/?book=the-cat&lang=en",
      "orientation": "portrait",
      "userType": "child",
      "cacheable": true,
      "icon": {
        "path": "static/icons/c0000000-0000-4000-8000-000000000009.png",
        "size": 99,
        "sha256": "002500c1c7c87d07fbaa5a88a9279fc03efcac06ba5f60c5cc53a2312c125673"
      },
      "packs": [
        {
          "kind": "engine",
          "id": "c0000000-0000-4000-8000-000000000007",
          "size": 943
        },
        {
          "kind": "core",
          "id": "c0000000-0000-4000-8000-000000000008",
          "size": 30
        },
        {
          "kind": "lang",
          "id": "c0000000-0000-4000-8000-000000000009",
          "size": 59
        }
      ]
    }
  ],
  "assets": [
    {
      "key": "en.grapheme.a",
      "type": "grapheme",
      "size": 0
    },
    {
      "key": "en.grapheme.b",
      "type": "grapheme",
      "size": 0
    },
    {
      "key": "en.grapheme.c",
      "type": "grapheme",
      "size": 0
    },
    {
      "key": "en.grapheme.d",
      "type": "grapheme",
      "size": 0
    },
    {
      "key": "en.grapheme.e",
      "type": "grapheme",
      "size": 0
    },
    {
      "key": "en.grapheme.f",
      "type": "grapheme",
      "size": 0
    },
    {
      "key": "en.grapheme.g",
      "type": "grapheme",
      "size": 0
    },
    {
      "key": "en.grapheme.h",
      "type": "grapheme",
      "size": 0
    },
    {
      "key": "en.grapheme.i",
      "type": "grapheme",
      "size": 0
    },
    {
      "key": "en.grapheme.j",
      "type": "grapheme",
      "size": 0
    },
    {
      "key": "en.grapheme.k",
      "type": "grapheme",
      "size": 0
    },
    {
      "key": "en.grapheme.l",
      "type": "grapheme",
      "size": 0
    },
    {
      "key": "en.grapheme.m",
      "type": "grapheme",
      "size": 0
    },
    {
      "key": "en.grapheme.n",
      "type": "grapheme",
      "size": 0
    },
    {
      "key": "en.grapheme.o",
      "type": "grapheme",
      "size": 0
    },
    {
      "key": "en.grapheme.p",
      "type": "grapheme",
      "size": 0
    },
    {
      "key": "en.grapheme.q",
      "type": "grapheme",
      "size": 0
    },
    {
      "key": "en.grapheme.r",
      "type": "grapheme",
      "size": 0
    },
    {
      "key": "en.grapheme.s",
      "type": "grapheme",
      "size": 0
    },
    {
      "key": "en.grapheme.t",
      "type": "grapheme",
      "size": 0
    },
    {
      "key": "en.grapheme.u",
      "type": "grapheme",
      "size": 0
    },
    {
      "key": "en.grapheme.v",
      "type": "grapheme",
      "size": 0
    },
    {
      "key": "en.grapheme.w",
      "type": "grapheme",
      "size": 0
    },
    {
      "key": "en.grapheme.x",
      "type": "grapheme",
      "size": 0
    },
    {
      "key": "en.grapheme.y",
      "type": "grapheme",
      "size": 0
    },
    {
      "key": "en.grapheme.z",
      "type": "grapheme",
      "size": 0
    }
  ]
}
```

| Field | Meaning |
|---|---|
| `schemaVersion`, `revision` | As in the language list. |
| `langCode` | The language code; the same as in the file's path. |
| `apps` | The language's apps, **in display order**. Show them in this order. |
| `apps[].id` | The app id (section 5). Unique in the file. |
| `engine` | The game's short name (its engine slug), for example `ftm`. |
| `book` | The book's short name for a book-player app, for example `the-cat`; `null` for other games. |
| `title` | The title to show, in this language. |
| `url` | The game's hosted address, built by the CMS from the game's URL template. It is not in the bucket. |
| `orientation` | `portrait`, `landscape` or `auto` (no lock). |
| `userType` | Who the app is for: `child`, `parent` or `both`. |
| `cacheable` | Whether the game may be kept for offline use. |
| `icon` | `path` (relative to the bucket base URL), `size` in bytes and `sha256` of the PNG. |
| `packs` | The packs to install, each `{ kind, id, size }`. The array order carries no meaning: order them by `kind` yourself (section 6). |
| `assets` | Optional, informational only (section 11). |

## 5. App ids

- An app id has the form `<engine>::<language>` (for example `ftm::en`) or `<engine>:<book>::<language>` (for
  example `crwp:the-cat::en`).
- Treat it as an opaque text label: use it as a key, compare it whole, and never take it apart to find the engine or
  the book. Use the `engine` and `book` fields for that.
- It is stable: the same game (and book) in the same language has the same id in every publish.
- More forms may appear later. Do not reject an id that matches neither form above.
- It replaces the old numeric `appId`. There is no mapping between the two.

## 6. Packs: three kinds, three separate downloads

Each app lists two or three packs. The order of `packs[]` carries no meaning (the format's schema says so), even though
the samples list them engine, core, lang: find each pack by its `kind`, never by its place in the array.

| `kind` | What it holds | Shared by |
|---|---|---|
| `engine` | The **game files**: the game's code and shared assets, the same for every language. | Every app of that game, in every language. |
| `core` | The **core data** of one book (only for a book-player app, when `book` is not `null`). | Every language of that book. |
| `lang` | The **game data** for one language: its text, audio and data files. | Only this app. |

- An app has exactly one `engine` pack and one `lang` pack. It has one `core` pack when `book` is set, and none
  otherwise.
- **Each pack is a separate download** with its own file list. A pack that several apps use (for example the `engine`
  of a game you already have in another language) has the same pack id in each of them: download it once.
- `size` is the total size in bytes of the pack's files. It equals `totalBytes` in the pack's manifest. Use it to show
  download sizes before you start.
- To install an app, put the files of its packs into one folder in `kind` order: `engine`, then `core`, then `lang`.
  Sort by `kind` yourself; do not rely on the array order. The game
  developer spec (section 7.4) requires game teams to keep the packs' paths apart, but the CMS does not check it.
- A pack's `indexRel` names its entry page, or is `""` when it has none (section 7). In the samples, the `engine` pack
  has the entry page. Which page the app opens after merging the packs, and with which query, is the app's choice and
  is not part of this format: the game developer spec (section 7.4) tells game teams the app opens `index.html` with
  the app's query; `url` is only the game's hosted address.

## 7. A pack's file list: `static/packs/<packId>/manifest.json`

<!-- sample: static/packs/c0000000-0000-4000-8000-000000000008/manifest.json -->
```json
{
  "itemId": "c0000000-0000-4000-8000-000000000008",
  "version": 1,
  "patchVersion": "2",
  "indexRel": "",
  "files": [
    {
      "path": "content/the-cat/book.json",
      "size": 30,
      "md5": "0835fc142036e7eacb5b291bff3eb46d",
      "sha256": "807ae8c6cc80ac0457a012ef9df3d05d41ce67bf42d767611ff47580c63e7780"
    }
  ],
  "totalBytes": 30
}
```

| Field | Meaning |
|---|---|
| `itemId` | The pack id. It equals the id in the path and in the language file. |
| `version` | The upload's version number for this game, book or language (1, 2, …). Informational. |
| `patchVersion` | The version of the path fixes the CMS applied to the entry page and scripts when it stored the pack (`"2"` today). Informational. |
| `indexRel` | The path of the pack's entry page (for example `index.html`), or `""` when the pack has none (book and language packs usually have none). |
| `files[]` | Every file: `path` inside the pack, `size` in bytes, `md5` (32 hex characters) and `sha256` (64 hex characters), sorted by `path`. |
| `totalBytes` | The sum of the files' sizes. |

- Each file is at `static/packs/<packId>/files/<path>`.
- A `path` is always relative: it never starts with `/`; no segment is empty or made only of dots (`.`, `..`); and it
  contains no `\`, `?`, `#` or control character. Joining it to your install folder never leaves that folder. You
  **SHOULD** still check this before you write.
- No two paths of a pack differ only in upper/lower case or Unicode form, and no path is both a file and a folder, so a
  pack installs the same on a case-insensitive file system. Empty files are not stored, so every file has `size` 1 or
  more.
- `files[]` is sorted by `path` in plain character-code order: by UTF-16 code units, as JavaScript's default string
  comparison does (not by locale, and not by Unicode code points or UTF-8 bytes).
- This shape is the same as the `PackManifest` the parent app reads today, so its per-file downloader can stay as it is.

## 8. Checking that a file arrived whole

| File | What to check |
|---|---|
| A pack file | Its byte count equals `size`, and its MD5 equals `md5` or its SHA-256 equals `sha256` (lower-case hex) from the pack manifest. |
| A pack as a whole | Every file in `files[]` is present and checked. Their sizes add up to `totalBytes`. |
| An icon | Its byte count equals `icon.size` and its SHA-256 equals `icon.sha256`. The icon has no MD5. |
| `index.json`, a language file, a pack manifest | They carry no checksum. A download is whole when it parses as JSON. Then check `schemaVersion` (section 10). |

- The checksums are of the bytes as stored in the bucket, which is what you download. The CMS checked them against the
  storage's own checksum when it stored each file.
- Check a file **before** you change it on the device (for example before patching the entry page).
- To test your check, use the sample pack file
  `static/packs/c0000000-0000-4000-8000-000000000008/files/content/the-cat/book.json`. These are its exact bytes, 30
  bytes of UTF-8 with **no trailing newline**:

<!-- bytes: static/packs/c0000000-0000-4000-8000-000000000008/files/content/the-cat/book.json -->
```text
{"book":"the-cat","version":1}
```

  | Check | Value |
  |---|---|
  | Size | 30 bytes |
  | MD5 | `0835fc142036e7eacb5b291bff3eb46d` |
  | SHA-256 | `807ae8c6cc80ac0457a012ef9df3d05d41ce67bf42d767611ff47580c63e7780` |

## 9. Caching, a new publish, and how to notice it

### 9.1 Cache times

| Files | `Cache-Control` |
|---|---|
| `static/v2/index.json`, `static/v2/languages/<code>.json` | `public, max-age=60` (60 seconds) |
| Pack files, pack manifests, icons | `public, max-age=31536000, immutable` (they never change) |

### 9.2 What a publish writes

1. It works out every language to publish, and writes each language's file.
2. Then it writes `index.json`, last.

- Every published language file is written again at **every** publish, with the new `revision`, even when nothing in
  that language changed. So a new `revision` alone does not mean that a language's apps changed.
- A language that leaves the list (staff made it inactive, or it has no app ready) is not deleted: its old file stays
  in the bucket with its old `revision`. Read only the languages that the current `index.json` lists.
- A publish never writes or changes pack files, pack manifests or icons. Those are stored at upload, under a new pack
  id each time, and never change.
- Because the JSON files may be cached for up to 60 seconds, you may see a new `index.json` with an older language
  file, or the other way round, for a short time.
- After a failed publish, the language files can be newer than `index.json` until the next successful publish. A fresh
  install then shows newer content than the CMS calls live (the CMS's live revision is the last successful publish).
- So `appCount` in `index.json` can disagree with the language file you read: count `apps[]` in the language file
  yourself rather than trust `appCount`.

### 9.3 Noticing a change without downloading again

**Recommended** steps when the device is online:

1. Fetch `static/v2/index.json`. If its `revision` **and** `publishedAt` both equal the ones you last applied, nothing
   was published: stop. Keep the pair as your "last applied" key: a revision number alone can come back (another
   environment, or a database restored or rebuilt).
2. For each language the user has, fetch its file and compare its `revision` with the index's:
   - **Lower**: an older cached copy (the 60-second cache, section 9.1). Keep what you have and try again a little
     later. A publish never causes this: it writes the language files before the index.
   - **Higher**: a publish is still writing (its language files are written, its index not yet), or a publish wrote
     the language files and then failed before writing the index. After a failure the file can stay like this until
     the next successful publish, and it is safe to use: before writing anything, the CMS checked that every pack and
     icon it names exists. Use it.
3. For each app, compare the pack ids with the ones you installed. **The same pack id means the same files**: do not
   download them again. A new pack id means new files: fetch its manifest and its files. A new pack id appears when
   staff move a pin of the language manifest to another version (or add a game); an upload alone changes nothing.
4. Compare `title`, the app order and the other app fields, and update them; they cost no download.
5. A new `icon.path` (or `icon.sha256`) means a new icon.
6. Apply the new revision on the device only when everything it needs is downloaded and checked. Until then, keep
   showing what is installed.

- Packs that the live revision uses, or that one of the 10 highest revision numbers uses (failed attempts count among
  those 10), are not removed from the bucket. Other packs may be removed when staff delete old versions. If a pack
  file answers 403 or 404 (a missing object, section 9.4), fetch `index.json` again: you probably hold an old revision.

### 9.4 When a request fails

A missing file answers **403 or 404**: the deployed buckets let anyone read a known file but not list the bucket, and
storage then answers a missing file with 403, not 404. Treat both as "not there".

| What happens | What the app does |
|---|---|
| `static/v2/index.json` answers 403 or 404 | Nothing has been published in this environment yet. Keep the bundled or installed content. |
| A language file that the index lists answers 403 or 404, or does not parse | Keep what you have for that language and try again later. |
| Any file answers 5xx or 429 | Back off (wait longer before each retry) and keep what you have. |
| An app, or one of its packs, has a value you do not know: an app's `orientation` or `userType`, or a pack's `kind` | Skip that app only. Use the rest of the file. |

## 10. Which fields are stable, and which may grow

- `schemaVersion` is an integer. This format is `2`.
- Adding a new **optional** field keeps `schemaVersion` at 2. The CMS can add one at any publish, without notice.
- Removing or renaming a field, or changing what a field means, needs a new number (`3`).
- Readers **MUST** ignore fields they do not know.
- A reader built for this page **SHOULD** refuse a language list or language file whose `schemaVersion` is not `2`, and
  keep the content it already has.
- Stable in version 2: every field shown in the tables of sections 3, 4 and 7, with its meaning and its allowed values.
  The pack manifest has no `schemaVersion`; its shape is the parent app's current `PackManifest` and is kept as it is.
- `assets` in a language file is optional today: it may be missing.

## 11. The language asset set (`assets`) is informational

- `assets` lists the language-library items (letters, sounds, syllables, words and sentences) that the language's apps
  use: each with its `key` (for example `en.grapheme.a`, stable and never reused), its `type`, and its `size` in bytes
  (`0` with no stored files, `null` when unknown). It is sorted by `key`, by UTF-16 code units.
- It holds **no download path**. Devices do not download library items in this version: the game data in each `lang`
  pack is still what the game uses.
- You **MAY** ignore it, or show it (for example as an estimated download size). It may be missing, and a failed check
  in the CMS never stops a publish.

## 12. Rollback

Staff can put an earlier revision back. To a device, a rollback looks like an ordinary publish:

- It gets a **new**, higher revision number. Revision numbers only go up (and can skip numbers, section 1).
- Its files are the earlier revision's files with two changes: `revision` is the new number (in every file), and
  `publishedAt` in `index.json` is the time of the rollback.
- The packs it points to are the earlier revision's packs. You may still have them installed; the same pack id means
  the same files (section 9.3), so nothing is downloaded again.
- The language list and the language files are written in the same order as a publish (languages first, the index
  last).

So never compare revisions to decide whether content is "older": always apply the current `index.json`.

## 13. Sample files

The samples are in the CMS API repository, in `docs/game-developer-spec/parent-app-samples/`, at their bucket paths:

| Sample | What it shows |
|---|---|
| `static/v2/index.json` | The language list of the publish (section 3) |
| `static/v2/languages/en.json` | A language with a two-pack app (`ftm::en`) and a three-pack app (`crwp:the-cat::en`), with an asset set (section 4) |
| `static/packs/c0000000-0000-4000-8000-000000000007/manifest.json` | The `engine` pack of `crwp:the-cat::en`, with an entry page |
| `static/packs/c0000000-0000-4000-8000-000000000008/manifest.json` | Its `core` pack (section 7) |
| `static/packs/c0000000-0000-4000-8000-000000000009/manifest.json` | Its `lang` pack |
| `static/packs/c0000000-0000-4000-8000-000000000008/files/content/the-cat/book.json` | The core pack's one file, to test a checksum (section 8) |

- They are made by the CMS's own code from the CMS's test data: each test-data ZIP is stored as a pack, exactly as an
  upload stores it, and then a Publish writes the files. The test data is small, so the files are small, and the
  publish time is fixed (`2026-11-20T09:30:00.000Z`).
- The JSON samples are indented for reading. The CMS writes the same JSON without spaces.
- Files published on the test environment, to try against a real bucket, are not linked here yet.

## 14. What changes for the app

How the parts of the current parent app (`lib/manifest.ts`, `lib/manifestSlots.ts`, `lib/packDownload.ts`,
`lib/contentBucket.ts`) map to this format:

| Today | In Manifest v2 |
|---|---|
| `static/manifests/index.json`: a listing of manifests (`id`, `type`, `langCode`, `displayName`, `devOnly`, `entryCount`, `updatedAt`) | `static/v2/index.json`: one entry per published language (`code`, names, `script`, `direction`, `appCount`). Each language file is made from that language's manifest in the CMS (section 1); other manifests (study, pilot) are not published in this version, and there are no `devOnly` entries. |
| `static/manifests/<id>.json` with `web_apps[]` | `static/v2/languages/<code>.json` with `apps[]` |
| A manifest's `version` text, `updatedAt` | `revision` (an integer that only goes up) and `publishedAt` |
| Numeric `appId` | Text app id, for example `ftm::en` (section 5) |
| `language`, `languageInEnglishName` on every app | Only in `index.json` (`name`, `englishName`, `nativeName`) |
| `appUrl` | `url` |
| `appIconUrl`, `iconArtifact` (`identity`, `url`, `size`, `md5`, `sha256`) | `icon` (`path`, `size`, `sha256`); the path changes with every new language pack, so it can serve as the identity |
| `user_type` | `userType` |
| `zips[]` with `name`, `url`, `size` and `packId` | `packs[]` with `kind`, `id`, `size`; there are no ZIPs to download |
| `static/packs/<packId>/manifest.json` and `files/<path>` | Unchanged |
| Pack file check: size, then MD5 | Unchanged (MD5 and SHA-256 are both in the manifest) |
| Icon check with `iconArtifact.md5` | **Must change**: the icon has no MD5 in v2; check its size and SHA-256 (`icon.size`, `icon.sha256`) |
| Core marker `pack:<packId>` | Still valid: a pack id still names files that never change |
| `development` flag, alternate manifests behind a developer switch | Not in v2: only what staff published is listed. A QA build reads manifests in QA from the QA location instead (section 17, to be confirmed) |
| CMS bucket or PUBLIC bucket chosen by a switch | One bucket base URL per environment; every path is relative to it |
| Bundled fallback (`games-index.json`) | Not part of this format; the app decides what it bundles |

## 15. Not settled yet

1. The bucket base URL of each environment is the app's configuration; this page does not list them.
2. The CDN is not cleared after a publish yet, so the JSON files can be up to 60 seconds old (section 9.1).
3. When and how often the app checks for a new publish is the app team's choice (section 9.3 is a recommendation).
4. The QA location (section 17) is to be confirmed with the parent app team: its paths, its index, how a QA build
   is pointed at it, and whether its files and index may stay publicly readable may change.

## 16. Maintaining this page

- It changes in pull requests to the CMS API repository, like the other developer spec documents, with a new version
  and a changelog entry.
- The samples are checked on every test run (`src/features/developer-spec/__tests__/developer-spec.samples.feature`):
  each must equal what the CMS publishes from its test data, and each sample shown on this page must equal its file.
- After an intended change to the format or the test data, regenerate the samples with
  `UPDATE_PARENT_APP_SAMPLES=1 npx jest developer-spec.samples`, review the diff, and update the samples shown here.

## 17. QA builds: the QA location (to be confirmed)

**To be confirmed with the parent app team.** This section describes what the CMS writes today (Git Issue #122); it
is not yet agreed with the team that builds the parent app, and it may change before it is.

When staff **promote** a manifest from Development to QA, the CMS writes it to the **QA location**, a separate folder
of the same bucket (default `static/qa/`; each environment may set another, never inside `static/v2/`). When staff
move it back to Development, or a Publish makes it Production, its file is deleted. A live (production) build of the
app **MUST NOT** read the QA location: it reads only `static/v2/` (sections 3 and 4).

| Path | What it holds |
|---|---|
| `static/qa/index.json` | `{ "updatedAt", "manifests": [{ "id", "purpose", "langCode", "name", "version", "path" }] }`: every manifest in QA now, any purpose (`language`, `study`, `pilot`, `other`); `path` is its file below |
| `static/qa/manifests/<id>.json` | One manifest, as a language file (section 4, `schemaVersion` 2): its apps that are switched on and complete, with the packs it pins. `revision` is the manifest's own version, not a publish revision, and there is no `assets` field |

- Both are served with `Cache-Control: no-cache`, so a QA build sees a promote at once.
- The packs a QA file points to are ordinary packs (sections 6 to 8), with the same checks.
- A manifest of a language that was deleted while in QA can stay listed until the next promote, move back or Publish.
- The QA location is in the same public bucket as the live files: anyone who knows the paths can read the QA files,
  and the index lists every manifest in QA (any purpose, with its name). Whether that public visibility is acceptable,
  or the QA location moves somewhere not public, is part of what is to be confirmed with the parent app team before
  the release.

---

## Changelog

- **1.3 — 2026-12-19** — Manifest states (Git Issue #122): section 1 defines Development, QA and Production, and says
  a manifest in Development or QA is never in the published files before a Publish; section 17 describes the QA
  location a QA build may read, publicly readable today, to be confirmed with the parent app team (section 15); section 14 points to it. The
  published files, their fields and the samples are unchanged; `schemaVersion` stays 2.

- **1.2 — 2026-12-18** — The CMS now builds each language file from that language's manifest, which pins the version
  of each pack (Git Issue #121): section 1 defines the language manifest (other manifests are not published in this
  version), section 14 no longer says "a language is the manifest", and 9.3 says a new pack id appears when staff move
  a pin or add a game, not at upload. The files, their fields and the samples are unchanged; `schemaVersion` stays 2.
- **1.1 — 2026-12-14** — After an independent review (Git Issue #87): packs are ordered by `kind`, not by array
  position (sections 4, 6); what to do when a request fails (section 9.4); the checksum sample's exact bytes and
  hashes on the page (section 8); a missing file answers 403 or 404; a publish still writing makes a language file
  higher, never lower, a failed publish can leave newer files than the live revision, and `appCount` is informational
  (sections 3, 9.2, 9.3); `revision` + `publishedAt` as the "last applied" key, language codes are CMS slugs, more app
  id forms may appear, orderings are by UTF-16 code units, and the icon check moves from MD5 to SHA-256 (sections 3,
  5, 7, 9.3, 11, 14).
- **1.0 — 2026-12-11** — First version: the files, reading order, app ids, the three pack kinds as separate downloads,
  checksums, caching, publish and rollback, stable fields, the informational asset set, samples, and what changes for
  the app.
