---
id: game-developer-spec
title: Curious Learning game developer specification
version: 2.4
updated: 2026-12-21
---

# Curious Learning game developer specification

**Version 2.4 · 2026-12-21** · Owner: Curious Learning engineering · Source: `docs/game-developer-spec/` in the CMS API
repository · Public copy: `GET /api/public/developer-spec/game-developer-spec` on the CMS API · MCP tool:
`developer_spec_get`

This document tells you how to build, package, test, upload and get delivered a web game that runs inside **Curious
Reader**, Curious Learning's offline-first literacy app, with its content managed in the **Curious Learning CMS**. It
replaces the Third-Party Game Developer Specification v1.11 and the two internal parent-app specifications it was
built from (compatibility spec v1.4, data-collection spec v1.1).

Companion documents (same URL pattern, same MCP tool): **Game asset requirements reference** (`asset-requirements`),
the format of `asset-requirements.json`; and **Reading the published content (Manifest v2)** (`parent-app-contract`),
how the parent app reads the files a Publish writes, with sample files.

---

## Orientation (for people new to Curious Learning)

**Who we are.** Curious Learning is a nonprofit that gives children free literacy apps in their own language. Many of
these children use shared, low-cost Android phones with little or no internet.

**Where your game runs.** Curious Reader (the "parent app" or "container") is an Android and iOS app. It downloads
games as ZIP packs, unpacks them on the phone and opens them in a WebView from `file://`, with **no network**. Your
game is an ordinary web build (HTML, JS, CSS, assets) that has been made to work fully offline.

**What you deliver.**

1. One **engine** ZIP: your game's code and shared assets.
2. One **language pack** ZIP per language, each with a square PNG icon: the text, audio and data for one language.
3. Optionally, for games built around reusable content units such as books, one **core** ZIP per unit.
4. Optionally, an `asset-requirements.json` in the engine ZIP: what a language must have in the CMS before your game
   can ship in it.

**How it reaches children.** You (or your AI agent) upload the ZIPs to the CMS with a personal token. Curious Learning
staff check them, add your game to the language's manifest or move its pins to your new upload, and press **Publish**
(an upload does not ship by itself, 11.8). Phones pick up the new content the next time they are online.

**What you need from Curious Learning.** A CMS account or a personal MCP token, an agreed engine slug (a short
permanent name such as `wordgarden`), an agreed `sub_app_id` for data reporting, and the language codes your game will
ship in (staff add new languages to the CMS). Ask your Curious Learning contact for these.

**How to read the rest.** Sections 1 to 12 are written for AI coding agents and build engineers: numbered rules,
**MUST** / **MUST NOT**, exact names, checklists. Section 13 (quick reference) is the one-page version. Section 14 lists
what we have not confirmed yet. Section 15 says how this document is maintained.

---

## How AI agents should use this document

- Key words: **MUST** / **MUST NOT** are requirements; a build that breaks one is not accepted. **SHOULD** is strong
  advice. "To confirm" marks a statement Curious Learning has not verified for the current CMS; treat it as likely but
  ask before relying on it.
- Read sections 1 to 8 before writing game code, 9 and 10 before preparing content, 11 before uploading.
- Fetch the latest version before starting work: the public URL above (no credentials), or the MCP tool
  `developer_spec_get` (any CMS MCP token). The `version` in the header changes with every edit.
- Names in `code` are exact: file names, tool names, fields, query parameters.
- When this document and the CMS's behaviour disagree, the CMS wins; report the difference to Curious Learning.

---

## Words used here

| Word | Meaning |
|---|---|
| **Container**, **parent app** | Curious Reader, the Android/iOS app that runs games offline |
| **CMS** | The Curious Learning CMS: its API (REST and MCP) and its web app. It stores games and language content and publishes what phones download |
| **Engine** | Your game's runtime (top tier). Identified by its **engine slug**, e.g. `ftm` |
| **Core**, **book** | Optional middle tier: a language-independent content unit reused across languages (e.g. a book's illustrations). Identified by a **core slug** (also called book slug), unique within its engine |
| **Language pack**, **lang pack** | The per-language tier: text, audio and data for one language (and one book, in a 3-tier game) |
| **Pack** | One uploaded version of an engine, core or language ZIP. Every upload is a new pack with its own **pack id** (a UUID) |
| **Layout A**, **2-tier** | engine + language packs (`hasCoreLevel: false`) |
| **Layout B**, **3-tier** | engine + cores + language packs (`hasCoreLevel: true`) |
| **Language code** | The CMS's code for a language, e.g. `english`, `spanish`, `isixhosa` (lowercase words, not ISO codes) |
| **App**, **language app** | One playable tile in one language: an engine (and book) with one language pack. Its **app id** is `<engine>::<lang>` or `<engine>:<book>::<lang>`, e.g. `ftm::spanish`. Treat it as opaque |
| **Publish**, **revision** | A staff action that writes the files phones read (the "Manifest v2" files). Each Publish is a numbered revision |
| **Schema app**, **gameplay data** | A different thing from a language app: a game whose level data is edited in the CMS against a JSON Schema (section 9.4) |

---

## 1. Runtime environment

The container downloads your packs, unpacks them on the device and loads your `index.html` in an embedded WebView
from a **`file://` URL**. There is no web server and often no internet.

1.1 **Origin is `file://`.** `window.location.origin` is the string `"null"`.

1.2 **No Service Workers.** Registration always fails from `file://`; the container stubs `navigator.serviceWorker`.

1.3 **No CORS for local files.** Relative XHR to files inside your unpacked folder works (with the caveats in 2.3).

1.4 **Network is blocked.** The container injects a strict CSP and a JS "NetGuard" shim that wraps `fetch`,
`XMLHttpRequest`, `WebSocket`, `EventSource`, `sendBeacon`, `Worker` and the `src`/`href`/`data` setters of asset
elements, rejecting every URL that is not `file:`, `data:`, `blob:` or `about:`. A native navigation gate fails closed
for non-local URLs. **Any outbound network call from your game is a bug**; it shows in the container's log as
`NETGUARD_BLOCK`.

1.5 **Launch URL.** The container opens:

```
file://…/<unpacked folder>/index.html?<your URL template's query>&cr_user_id=<id>[&cr_child_id=<id>][&cr_legacy_owner=1]
```

- **Your URL template** is set when you first upload your engine (section 11.4), e.g.
  `https://wordgarden.example.org/?cr_lang={lang}` (Layout A) or
  `https://wordgarden.example.org/?cr_book={book}&cr_lang={lang}` (Layout B). The CMS fills `{lang}` with the CMS
  language code and `{book}` with the core slug, for every app, and publishes the filled URL. Only the query string
  matters on the device; the host is used when the game is served from the web.
- The parameter names are the ones your template uses. **Use `cr_lang` and `cr_book`** (the convention every
  Curious Learning game follows) unless Curious Learning agrees another name with you.
- The container adds:

| Parameter | Meaning |
|---|---|
| `cr_user_id` | The device's user identity, for data reporting (section 10). Opaque |
| `cr_child_id` | Which child is playing (up to four share a device). Opaque (today a UUID). Section 5 |
| `cr_legacy_owner` | `1` for exactly one child per device: the one that adopts save data from before per-child state. Section 5 |

- Read every parameter from `window.location.search`. **Ignore any `cr_*` parameter you don't recognise.**
- Do not add a parameter of your own that the container must fill (for example to start at a level): there is none
  today.

1.6 **HTML patches are backstops.** At upload the CMS rewrites root-relative `src`/`href`/`action="/x"` in your entry
HTML to `./x` and a webpack `publicPath` of `"/"` to `"./"` in JS files at the root or in `static/js/`. The container
also strips CDN `<script>` tags and Facebook Pixel blocks and stubs the service worker. **Build your game so none of
these patches changes anything.**

---

## 2. Offline compliance

### 2.1 Everything relative

- Every static asset (JS, CSS, images, fonts, audio, WASM, animation files) MUST be reachable by a **relative path**
  from `index.html`.
- Set your bundler's public path to `./` (webpack `output.publicPath: './'`), so dynamic `import()` and lazy chunks
  resolve from `file://`.
- MUST NOT use absolute paths (`/assets/foo.png` resolves to the filesystem root). CSS `url(...)` values and static
  `<img src>` are not rewritten by anyone: they MUST be relative in your build.
- MUST NOT build asset URLs from `window.location.origin` (it is `"null"`). If you need a base:

  ```js
  const base = window.location.protocol === 'file:' ? '.' : window.location.origin;
  ```

- Data files (e.g. language JSON) MUST NOT contain absolute CDN URLs for audio or images; rewrite them to relative
  paths in a post-build step. Nobody rewrites URLs inside JSON.
- No `.map` files in the shipped ZIPs.
- Audit after building: `grep -r "src=['\"]/" build/` and `grep -r "url(/" build/` MUST find no game-critical paths.

### 2.2 No hard network dependencies

The game MUST reach its playable state with the device fully offline.

- Any external call at start-up (analytics init, feature flags, remote config, error reporting) MUST be absent from
  the standalone build (preferred, section 6.2) or wrapped in a 5-second timeout and try/catch:

  ```js
  try {
    await Promise.race([
      externalService.initialize(),
      new Promise((resolve) => setTimeout(resolve, 5000)),
    ]);
  } catch (e) { /* offline: continue */ }
  ```

  Without internet a TCP connection can take 75 seconds to time out; an unguarded `await` freezes the loading screen.
- Analytics and error-reporting calls after start-up MUST be fire-and-forget: never `await`ed on a path that affects
  the UI, never allowed to throw into gameplay.
- The loading screen MUST NOT depend on network availability.
- MUST NOT gate gameplay on `navigator.onLine` (it can say `true` with no connectivity).
- Game state (progress, scores, settings) MUST be kept in `localStorage`, per child (section 5). Do not use
  IndexedDB-backed network-sync libraries.

### 2.3 `file://` loader quirks (critical)

Two Android WebView quirks break the usual "fetch + Cache API" loader:

1. **`window.fetch()` rejects `file://` URLs** with `TypeError: Failed to fetch`, even for files that load fine via
   `<img>`, `<audio>` or XHR.
2. **The Cache Storage API is HTTP(S) only.** `cache.put()` on a `file://` request always rejects with
   `Request scheme 'file' is unsupported`.

Required pattern: detect the origin once and pick the loader.

```js
const IS_FILE_ORIGIN = typeof window !== 'undefined' && window.location.protocol === 'file:';

async function loadBinary(url) {
  if (IS_FILE_ORIGIN) {
    return await new Promise((resolve, reject) => {
      const xhr = new XMLHttpRequest();
      xhr.open('GET', url, true);
      xhr.responseType = 'arraybuffer';
      xhr.onload = () => {
        // file:// success reports status 0 (no HTTP layer)
        if (xhr.status === 0 || xhr.status === 200) resolve(xhr.response);
        else reject(new Error(`XHR ${xhr.status} for ${url}`));
      };
      xhr.onerror = () => reject(new Error(`XHR network error for ${url}`));
      xhr.send();
    });
  }
  const cache = await caches.open('game-assets'); // HTTP(S) builds only
  let response = await cache.match(url);
  if (!response) {
    response = await fetch(url);
    if (response.ok) await cache.put(url, response.clone());
  }
  return await response.arrayBuffer();
}
```

- Use `loadBinary()` for **every** locally loaded binary: fonts (build a `FontFace` from the buffer), audio buffers,
  JSON data, animation and WASM files.
- MUST NOT call `caches.open(...)` (or any Cache API method) on a `file://` code path.
- MUST NOT use `window.fetch()` for local assets in the standalone build.
- Preloading MUST use `Promise.allSettled`, not `Promise.all`: one missing or corrupt asset must not strand the loading
  screen. For audio, substitute a 1-frame silent buffer on decode failure so playback code never crashes.

### 2.4 Other guards

- `BroadcastChannel` construction may throw on `file://`: wrap it in try/catch and null-guard every use.
- `index.html` MUST contain no external `<script src="https://…">` (Workbox CDN, Google Tag Manager, Facebook Pixel).
  A `<link rel="manifest">` is tolerated but MUST NOT be needed for gameplay.
- Put your `<canvas>` (or root element) in the HTML before your JS runs, so synchronous DOM queries succeed.
- MUST NOT call `navigator.serviceWorker.register()`; in code shared with a PWA build, guard it:
  `if (window.location.protocol === 'file:') return;`.
- MUST NOT use WebSockets or EventSource for game data.

---

## 3. Allowed and forbidden modules

### 3.1 Forbidden in the standalone (container) build

| Module or pattern | Why |
|---|---|
| Service Workers / Workbox runtime registration | Always fails on `file://` |
| Cache Storage API on any `file://` path | Always rejects (2.3) |
| `window.fetch()` for local assets | Rejects on Android WebView (2.3) |
| Feature-flag SDKs at run time (Statsig, `@statsig/js-client`, `@curiouslearning/features`) | Network init hangs offline; use a build-time stub returning defaults |
| Google Tag Manager (`gtag.js` tag or injection) | Blocked; errors |
| Sentry or other crash reporters that phone home | Blocked; replace `Sentry.init()` with a stub |
| Analytics SDKs as the reporting path (GA4 / Firebase Analytics, Mixpanel, …) | The container's bridge (section 10) is the only supported path for new games |
| Firebase dynamic web-config fetch | Network at start-up; pass a static config object in CDN builds |
| WebSockets / EventSource | Need a server |
| `uuid`-style packages needing `crypto.getRandomValues` polyfills or Node built-ins | Use `crypto.randomUUID()` with the fallback in 10.4 |
| Facebook Pixel and similar trackers | Stripped by the container; console noise |
| Anything that needs the network for core gameplay | The device is offline by design |

### 3.2 Rive animations (allowed, with conditions)

`@rive-app/canvas` ships two WASM files, and many Android WebViews (Xiaomi MIUI, Huawei, older Samsung) cannot
instantiate the full `rive.wasm`. Rive's own recovery fetches `rive_fallback.wasm` from `cdn.jsdelivr.net`, which is
blocked offline: the game freezes on the loading screen after loading everything else. Both changes are required:

1. Bundle both WASM files, e.g. with CopyWebpackPlugin:

   ```js
   new CopyWebpackPlugin({ patterns: [
     { from: 'node_modules/@rive-app/canvas/rive.wasm',          to: 'assets/rive/rive.wasm' },
     { from: 'node_modules/@rive-app/canvas/rive_fallback.wasm', to: 'assets/rive/rive_fallback.wasm' },
   ]}),
   ```

2. Force the fallback on `file://` before any `Rive` instance exists:

   ```js
   import { RuntimeLoader } from '@rive-app/canvas';
   if (window.location.protocol === 'file:') {
     RuntimeLoader.setWasmUrl('./assets/rive/rive_fallback.wasm');
   }
   ```

MUST NOT rely on Rive's automatic CDN fallback.

### 3.3 dotLottie animations (allowed, with conditions)

Packaged `.lottie` files are supported as opaque ZIP-based assets. Support is **game-owned**: your engine bundles a
browser dotLottie runtime and its `.lottie` files; the container provides no dotLottie API.

- Put the runtime and animations under relative paths, e.g. `./assets/dotlottie/dotlottie-web.js` and
  `./assets/dotlottie/celebration.lottie`. No CDN runtime, remote animation or network fallback.
- The container serves `.lottie` bytes unchanged as `application/zip`. Keep the files packaged with their `.lottie`
  extension; do not unpack or rewrite them.
- Load bytes with `loadBinary()` (2.3) when the runtime accepts bytes. If it only takes a URL, pass a relative URL and
  confirm that runtime version uses XHR (not `fetch`) on `file://`.
- Animation failure MUST be non-fatal: show a static fallback or hide the animation; never leave loading or gameplay
  waiting for it.

```js
async function loadCelebration() {
  try {
    const bytes = await loadBinary('./assets/dotlottie/celebration.lottie');
    return await createDotLottieAnimation({ canvas: document.querySelector('#celebration'), data: bytes, autoplay: true, loop: false });
  } catch (error) {
    console.warn('Optional celebration animation unavailable', error);
    document.querySelector('#celebration')?.setAttribute('hidden', '');
    return null;
  }
}
```

### 3.4 Generally safe

Canvas and WebGL, the Web Audio API (`decodeAudioData` on buffers from `loadBinary()`), `localStorage`, XHR for local
assets, relative dynamic `import()` with `publicPath: './'`, web fonts via `FontFace` from ArrayBuffers.

---

## 4. Media formats

### 4.1 Audio

- Per-language audio lives under `./lang/<langCode>/audios/` in your build; shared audio under `./assets/audios/`.
- MP3 and WAV are safe on every target WebView. Prefer MP3 for size; WAV is fine for very short effects. Avoid OGG
  and Opus (support varies on older iOS WebViews).
- Audio references in data files MUST be relative (`lang/isixhosa/audios/LetterA.mp3`).
- Decode with Web Audio from `loadBinary()` buffers, or play with `<audio src>` / `new Audio(relativeUrl)`; both work
  on `file://`.

### 4.2 Images

- PNG, JPEG, WebP and SVG render in the WebView.
- A file MUST be the format its extension says. A `.png` that is really WebP or JPEG renders in the WebView but breaks
  Android packaging tools downstream. Check with `file image.png` (it must say `PNG image data`); re-encode if not.

### 4.3 Language pack icons

Every language pack upload carries its tile icon, **beside** the ZIP (never inside it):

- **True PNG** (the CMS checks the PNG signature), at most **2 MB**.
- Square; 512×512 recommended (at least 192×192). The CMS does not check the size.
- One per tile: per (engine, language), or per (engine, book, language) in Layout B.
- A language pack upload without an icon is refused.

---

## 5. Per-child saved state (`cr_child_id`)

Up to four children can share one device. The container tells the game who is playing with `cr_child_id` in the
launch URL. `cr_user_id` still identifies the device. The container never reads, moves or clears your storage:
keeping children apart is the game's job.

5.1 Read `cr_child_id` once at start-up, before any saved state is read.

5.2 When it is present, every piece of **learner state** (progress, levels, scores, stars, unlocked items, last
position, per-learner settings) MUST be stored under the key `cr:<cr_child_id>:<the key you use today>`.

5.3 When it is absent or empty, behave exactly as before (plain keys). The same build must work in older containers
and in a browser.

5.4 **Device state stays un-namespaced:** asset or cache flags, build and content version markers, anything the
container seeds for you (e.g. FTM's `is_cached`). Rule of thumb: if it would be wrong for a sibling to inherit it,
namespace it; if it describes the installed files, don't.

5.5 **Legacy save data.** Data saved before this rule names no child. The container adds `cr_legacy_owner=1` for
exactly one child per device. Only when that flag is present, and only once per device, copy each legacy learner key
to that child's namespaced key **if the namespaced key does not exist yet**, then set `cr:legacy_adopted` to the child
id. Leave the legacy keys in place (an older app version may read them) and never read them again while `cr_child_id`
is present. Without the flag, never read legacy keys: a new child starts from zero.

5.6 MUST NOT delete, list or read another child's keys. A child removed in the container stops being launched; their
keys may remain.

5.7 Reporting (section 10) is unchanged; anything you derive from saved state MUST come from the current child's
state.

Reference implementation; route every learner read and write through it:

```js
// childStorage.js: per-child localStorage for the Curious Reader container.
const params = new URLSearchParams(window.location.search);
const CHILD_ID = params.get('cr_child_id') || '';
const LEGACY_OWNER = params.get('cr_legacy_owner') === '1';
const ADOPTED_KEY = 'cr:legacy_adopted';

const nsKey = (key) => (CHILD_ID ? `cr:${CHILD_ID}:${key}` : key);

export const childStorage = {
  getItem: (key) => localStorage.getItem(nsKey(key)),
  setItem: (key, value) => localStorage.setItem(nsKey(key), value),
  removeItem: (key) => localStorage.removeItem(nsKey(key)),
};

/** Call once at start-up, before reading saved state, with the legacy keys that hold learner state. */
export function adoptLegacyState(legacyLearnerKeys) {
  try {
    if (!CHILD_ID || !LEGACY_OWNER) return;
    if (localStorage.getItem(ADOPTED_KEY)) return;
    for (const key of legacyLearnerKeys) {
      const legacy = localStorage.getItem(key);
      if (legacy !== null && localStorage.getItem(nsKey(key)) === null) {
        localStorage.setItem(nsKey(key), legacy);
      }
    }
    localStorage.setItem(ADOPTED_KEY, CHILD_ID);
  } catch (e) { /* storage unavailable: play on with empty state */ }
}
```

If legacy key names depend on the language (FTM: `<lang>gamePlayedInfo`), adopt every language's keys in that one
pass (enumerate `localStorage` and match your own key pattern): adoption runs only once.

---

## 6. Building

### 6.1 Build requirements

- Bundler public path `./` (2.1).
- No `.map` files in the shipped output.
- Language-specific files only under `lang/<langCode>/`; everything else is the engine (section 7).

### 6.2 Standalone build target (required for new games)

The graceful-failure rules in 2.2 are the minimum. In the **standalone** build those calls MUST NOT exist at all.
Produce a dedicated standalone build (e.g. `STANDALONE=true` with webpack's `DefinePlugin`) in which feature flags,
Google Tag Manager, dynamic Firebase config and Sentry are replaced by build-time stubs and tree-shaken out:

```js
// webpack.config.js
new webpack.DefinePlugin({
  'process.env.STANDALONE': JSON.stringify(process.env.STANDALONE || 'false'),
}),
```

```ts
// src/integrations/featureFlags.ts
let featureFlagService;
if (process.env.STANDALONE === 'true') {
  featureFlagService = { initialize: async () => {}, get: () => false };
} else {
  const { FeatureFlagService } = await import('@curiouslearning/features');
  featureFlagService = new FeatureFlagService(/* ... */);
}
```

If you cannot add a build flag, gate each integration on `window.location.protocol === 'file:'` (the SDK code stays in
the bundle, but the calls don't fire).

| Call | Standalone build (`file://`) | Web (CDN) build |
|---|---|---|
| Statsig and other feature flags | Not in the bundle; stub returns `false` for every gate | Wrapped as in 2.2 |
| Google Tag Manager | Not loaded, not injected | Allowed |
| Firebase web config fetch | Not used; static config object | Allowed |
| Sentry | Stubbed | Allowed |
| The `cr_event` bridge (section 10) | **Included** (never stub it: it makes no network calls) | No-op outside the container |
| Game-side GA4 / Firebase Analytics | Legacy only, tolerated, must never block; new games report through the bridge | Allowed |

Goal: with the device offline, the container's log shows **zero** `NETGUARD_BLOCK` entries during loading and
gameplay. Keep `assets/`, `lang/`, fonts and `index.html` byte-identical between your web and standalone builds; only
the JS should differ.

---

## 7. Packaging: ZIPs and packs

### 7.1 Choose a layout

| Your content | Layout | `hasCoreLevel` |
|---|---|---|
| No language-independent content unit reused across languages | **A**: engine + language packs | `false` |
| Content units (e.g. books) whose illustrations or structure are shared across languages while text and audio vary | **B**: engine + one core per unit + language packs per (unit, language) | `true` |

The **engine** is always the top tier, in both layouts. "Core" means only the optional middle tier. The historical
ZIP file names below use the token `-core` for the **engine** and `-book-` for the **core** tier; keep these names.

### 7.2 File names

| Tier | File name | Contents | One per |
|---|---|---|---|
| engine | `<engine>-core.zip` | `index.html`, engine JS/CSS, shared assets, fonts, WASM | engine version |
| core (B only) | `<engine>-book-<coreSlug>.zip` | the unit's language-independent content | core unit |
| lang (A) | `<engine>-lang-<langCode>.zip` | `lang/<langCode>/` only | language |
| lang (B) | `<engine>-book-<coreSlug>-lang-<langCode>.zip` | that unit's per-language files only | (unit, language) |

- `<engine>` and `<coreSlug>`: lowercase letters, digits and hyphens, starting with a letter or digit, at most 64
  characters (`^[a-z0-9][a-z0-9-]*$`). Agreed with Curious Learning and reserved permanently (11.3).
- `<langCode>`: the CMS language code (`english`, `isixhosa`). New languages are added by Curious Learning staff
  first; an upload never creates one.
- **One language per ZIP.** Never combine languages.
- The CMS identifies a pack by the upload's fields (`kind`, `engineSlug`, `bookSlug`, `langCode`), not by the file
  name; keep the names anyway (people and older tooling use them).

### 7.3 Internal structure

Engine ZIP, paths relative to the ZIP root (no wrapping folder):

```
index.html                ← entry point, at the root
<engine bundle>.js
*.css
asset-requirements.json   ← optional (section 9.3; root or one folder down)
assets/
  audios/                 ← shared, language-independent audio
  fonts/
  images/
  rive/                   ← rive.wasm + rive_fallback.wasm + .riv (if you use Rive)
  dotlottie/              ← runtime + .lottie files (if you use dotLottie)
```

- The engine ZIP MUST NOT contain a `lang/` folder.
- Language ZIP:

  ```
  lang/
    <langCode>/
      <your language data>.json
      audios/
        <every audio file the data references>
  ```

- Layout B: the core ZIP carries the unit's language-independent subtree; its language ZIPs carry only that unit's
  per-language files.

### 7.4 Packs merge into one folder

The container unpacks the packs of one app into one folder in order **engine → core → lang** and opens `index.html`
with the app's query. So:

- The ZIPs MUST occupy disjoint paths: no file in a later ZIP may have the same path as a file in an earlier one
  (engine at the root, language files under `lang/<langCode>/`, a core unit under its own subtree).
- Keep everything language-specific out of the engine: it is shared by every language.
- The CMS's in-browser preview merges the same way and lets a later file win; how the parent app treats a clash is
  **to confirm**, so never rely on it.

### 7.5 What the CMS checks in a ZIP

The CMS checks the **archive**, not your game's layout. An upload is refused (400) when the ZIP:

- is not a ZIP, or has no files;
- has a symlink, an encrypted entry, a name with `\`, `?`, `#` or a control character, an empty or dot-only path
  segment, `..` or an absolute path, or a segment over 255 bytes;
- has a path too long to store: the stored path `static/packs/<packId>/files/<path>` may be at most 1,024 bytes, so
  keep each path in the ZIP under about 960 bytes (UTF-8);
- has duplicate paths, paths that differ only in case or Unicode form, or a path that is both a file and a folder;
- has more than **2,000 files** or unpacks to more than **300 MiB**, or the ZIP itself is over **200 MB**.

It silently drops folders, `__MACOSX/…`, `.DS_Store`, `Thumbs.db` and empty files. It does **not** check that
`index.html` is at the root, that the engine has no `lang/`, or that a language ZIP holds only `lang/<langCode>/`:
those rules are yours (checklist 12.3). Compression: any deflate level; store-only (level 0) unpacks fastest on low-end
phones.

### 7.6 What the CMS does with a pack

At upload the CMS unpacks the ZIP once and stores every file at `static/packs/<packId>/files/<path>`, with a
`static/packs/<packId>/manifest.json` that lists each file's path, size, MD5 and SHA-256, the total size and the
entry page's path (`indexRel`: the shallowest `index.html`). Pack files are immutable: a new upload is a new pack id,
never a change to an old one. The language pack's icon is stored as `static/icons/<packId>.png`. Phones download packs
from these files (section 11.8).

---

## 8. Language content: what goes where

8.1 **Every language pack is yours.** The CMS does not generate language packs: you build each one from your game's
language data and upload it. The CMS publishes only small index files that tell phones which packs make up each app
(section 11.8).

8.2 **Audio and pictures stay in the language ZIP.** Letter sounds and pictures, word, syllable and sentence
recordings, feedback and other audio your game plays MUST be in the language pack (`lang/<langCode>/…`), referenced by
relative paths. The CMS's language files list the language's library assets (`assets[]`, 8.4) for information only;
phones do not download them separately today.

8.3 **The language library.** The CMS keeps, per language, a library of letters (graphemes), sounds (phonemes),
syllables, words and sentences, with recordings and pictures, curated by Curious Learning staff. Your game can declare
what it needs from that library (section 9). Exporting library content into your language pack is your build's job
today (how to get it: ask Curious Learning; an export format is **to confirm**).

8.4 **Language asset sets.** Each published language file lists `assets[]`: `{ key, type, size }` for every library
item that a published app's requirements rule matches, and every letter, syllable, word or sentence a gameplay data
document of that language references. `key` is `<lang>.<type>.<slug>`; `type` is `grapheme`, `phoneme`, `syllable`, `word` or
`sentence`. It informs only; nothing is downloaded from it in Manifest v2.0.

8.5 **Gameplay data and phonics media come from your language pack.** Games MUST read app contents (levels, texts) and
phonics media from their own language pack, never live from the CMS API, so they work offline. Note: the CMS still
serves gameplay data documents (`/api/public/contents/<id>`) and the recordings they reference
(`/api/public/graphemes/…`, `/api/public/words/…`, `/api/public/syllables/…`, `/api/public/sentences/…`) publicly for
existing web games, and how gameplay data edited in the CMS gets into a language
pack is an open question (CLT-226): **to confirm** before you build anything that depends on it.

---

## 9. Gameplay data and asset requirements

### 9.1 Schema apps (gameplay data edited in the CMS)

Some games keep their level data (levels, feedback texts and the like) in the CMS, as one JSON document per name and
language ("app contents"), checked against the game's JSON Schema. Such a game is a **schema app** (`/api/apps`). It is
**not** a language app such as `ftm::spanish`.

- Publish your schema as `content-schema.json` next to your game's web URL (`https://x.org/game/?…` →
  `https://x.org/game/content-schema.json`); a CMS admin imports it (at most 5 MB, fetched within 10 s).
- Or ship it inside your engine ZIP as `content-schema.json`, at the ZIP's root or one folder down (at most 5 MB, UTF-8
  JSON, a JSON Schema 2020-12 object). The upload reads it and keeps it as a **proposal** for the schema app linked to
  your engine; a CMS admin saves it as a schema version. An upload never changes the schema by itself, and a bad file
  never fails the upload: the upload's answer says what became of it (`schema`: `proposed`, `unchanged`, `unlinked`
  when no app is linked to the engine yet, `invalid` with the reason, or `none`).
- Editors then write documents in the CMS; AI agents can read and edit them with the `apps_*` and `app_contents_*`
  MCP tools (an `edit` token).
- Whether a schema app suits your game is decided with Curious Learning.

### 9.2 Asset requirements: what a language must have

A game can say what a language's library must contain before the game is ready in that language, e.g. "every letter,
each with audio" or "at least 180 words tagged `ftm`, each split into at most 8 stones". The CMS checks each language
against the list and shows staff what is missing. A failing check **informs; it never blocks Publish**.

### 9.3 `asset-requirements.json` in your ZIP

- Put `asset-requirements.json` at the root of your **engine** ZIP (or one folder down; the shallowest wins). A Layout
  B game may add one to a **core** ZIP: its rules add to or replace the engine's for that unit. Language ZIPs are never
  read.
- At most 1 MB unpacked and 64 kB packed.
- The file never makes the upload fail. The upload's answer says what happened in `requirements`: `none` (no file),
  `saved` or `unchanged` (with the version number), or `invalid` / `error` (with the reason). Fix an `invalid` file and
  upload again.
- A version that comes from a ZIP is **not active** until a CMS admin activates it.
- Format, every field and examples: the **Game asset requirements reference** (`asset-requirements`).

Minimal example:

```json
{
  "formatVersion": 1,
  "note": "Word Garden 1.0",
  "rules": [
    {
      "key": "letters",
      "label": "Every letter, with audio",
      "assetType": "grapheme",
      "minCount": 20,
      "allMustPass": true,
      "validations": [{ "type": "audioRequired", "severity": "blocking" }]
    }
  ]
}
```

### 9.4 Checking a language

`requirements_check` (MCP, any token) or `GET /api/requirements/<engine>[/cores/<core>]/check?language=<code>`
(signed in) answers, per rule: how many items match, pass and are still needed, and which items fail which check, and
an overall `status`: `complete`, `warnings`, `blocking`, or `no-requirements`.

---

## 10. Data reporting: the `cr_event` contract

Your game reports usage by posting envelopes over the WebView bridge. The container validates and deduplicates them,
stores them offline, and syncs them to Curious Learning's analytics when the device is online. **The game performs no
network I/O for reporting**: that is what makes it work offline.

### 10.1 Transport

```js
window.ReactNativeWebView.postMessage(jsonString)
```

Post one JSON **string**: `{ "type": "cr_event", "payload": { …envelope (10.2)… } }`.

- The game is inside the container exactly when `typeof window.ReactNativeWebView?.postMessage === 'function'`. When
  it is absent (browser, web build), reporting MUST silently do nothing.
- One envelope per message, at most **64 KB** (a larger one is rejected whole).
- Fire-and-forget: never `await`ed, always inside try/catch.
- MUST NOT batch, queue or retry: the container buffers and retries. Emit when the event happens.

### 10.2 Envelope

```json
{
  "payload_id": "f4f9c2aa-1f3f-4f0e-9d1a-7b6f0c2f3a11",
  "cr_user_id": "9aa3o9mo4v02p4l6idndujs5g32026311194023",
  "sub_app_id": "yourgame",
  "payload_version": 1,
  "collection": "user_sessions_data",
  "timestamp": "2026-07-08T14:14:03.023Z",
  "data": { "type": "level_completed", "lang": "english", "score": 5, "max_score": 8 },
  "options": {}
}
```

| Field | Rule |
|---|---|
| `payload_id` | UUID v4, **new for every payload**. It is the dedup key: reusing one silently loses data |
| `cr_user_id` | From the launch URL's `cr_user_id`; `""` if absent (the container fills it). Never invent your own |
| `sub_app_id` | Stable lowercase game id agreed with Curious Learning's data team; never changes between releases |
| `payload_version` | `1` |
| `collection` | `"user_sessions_data"` or `"summary_data"`; anything else is rejected |
| `timestamp` | ISO-8601 UTC: `new Date().toISOString()` |
| `data` | Your fields; JSON-serialisable only (no `undefined`, `NaN`, `Infinity`, functions, cycles). New fields may be added any time |
| `options` | `summary_data` only (10.3); omit or `{}` otherwise |

Do **not** put the child id in the envelope: the container stamps the child it launched on every payload.

### 10.3 Collections

- **`user_sessions_data`**: granular and append-only, one record per event (level completed, session start, score).
  `options` is ignored. In `data` always include `type` (snake_case event name) and `lang`; always send `max_score`
  with any `score`; pick one time unit for durations and keep it.
- **`summary_data`**: one lifetime-aggregate document per child per game (and language). Fields merge per `options`:
  `"add"` (numeric increment from 0) or `"replace"` (overwrite; the default for a field not listed). Example after a
  level:

  ```json
  {
    "data":    { "levels_played": 1, "total_time_played": 95, "last_level_number": 7 },
    "options": { "levels_played": "add", "total_time_played": "add", "last_level_number": "replace" }
  }
  ```

  Invalid per-field operations are skipped and logged; the rest still apply.

### 10.4 Reference implementation

Dependency-free; the envelope is the contract, not this code:

```ts
const SUB_APP_ID = 'yourgame'; // agreed with the Curious Learning data team

const crUserId = new URLSearchParams(window.location.search).get('cr_user_id') ?? '';

function uuidv4(): string {
  if ('randomUUID' in crypto) return crypto.randomUUID();
  const b = crypto.getRandomValues(new Uint8Array(16));
  b[6] = (b[6] & 0x0f) | 0x40; b[8] = (b[8] & 0x3f) | 0x80;
  const h = Array.from(b, (x) => x.toString(16).padStart(2, '0'));
  return `${h.slice(0, 4).join('')}-${h[4]}${h[5]}-${h[6]}${h[7]}-${h[8]}${h[9]}-${h.slice(10).join('')}`;
}

function emit(
  collection: 'user_sessions_data' | 'summary_data',
  data: Record<string, unknown>,
  options?: Record<string, 'add' | 'replace'>,
): void {
  try {
    if (typeof (window as any).ReactNativeWebView?.postMessage !== 'function') return;
    (window as any).ReactNativeWebView.postMessage(JSON.stringify({
      type: 'cr_event',
      payload: {
        payload_id: uuidv4(),
        cr_user_id: crUserId,
        sub_app_id: SUB_APP_ID,
        payload_version: 1,
        collection,
        timestamp: new Date().toISOString(),
        data,
        ...(options ? { options } : {}),
      },
    }));
  } catch { /* never let reporting break gameplay */ }
}
```

### 10.5 Rules

MUST: a fresh UUID per payload · `cr_user_id` from the URL · only the two collections · fire-and-forget and
exception-safe · silent no-op outside the container · the bridge included in the standalone build · `sub_app_id` and
`data.type` values stable across releases (they are analytics filter keys; renames orphan history) · report from the
current child's saved state.

MUST NOT: network I/O for reporting (no Firestore SDK, no analytics endpoints) · `options` with `user_sessions_data` ·
more than 64 KB · batching, queueing or retrying · unbounded high-frequency events (per frame or per tap; one per
puzzle is the floor, and even that only when the data team asks) · deriving or storing your own user or device ids.

### 10.6 What happens to your payload (informative)

The container validates the envelope, fills an empty `cr_user_id`, deduplicates on `payload_id`, stamps the child,
app version, country, language and campaign, and keeps it in an on-device outbox until it can sync. `summary_data`
operations are applied on the device to one aggregate per (child, `sub_app_id`, language). When online, the data goes
to Curious Learning's Firestore and on to BigQuery (raw export, then typed views the data team maintains; your
`sub_app_id` is stored as `app_id`). Removing or renaming `data` fields: tell the data team. A breaking envelope change
needs a `payload_version` bump and a container release: avoid it.

---

## 11. Uploading and delivery (Curious Learning CMS)

### 11.1 Overview

1. Get access (11.2).
2. Reserve your engine slug, once, forever (11.3).
3. Upload the engine ZIP; the first upload sets the title and URL template (11.4).
4. Layout B: reserve each core slug and upload each core ZIP (11.5).
5. Upload each language pack with its icon (11.6).
6. Check the upload and the language's requirements (11.7).
7. Curious Learning staff add your game to the language's manifest, or move its pins to your new upload, then press
   **Publish**; phones get it (11.8).

There is no "promote to production" step, and **an upload does not ship by itself.** Each language has a **language
manifest** in the CMS: the list of its games, in display order, with the version of each part (engine, core, language
pack) that every game ships, its **pinned** version. Publish ships what the language manifests pin. A new upload ships
only once Curious Learning staff add the game to the language's manifest (its first language pack there) or move the
pin to the new version (11.8). Tell staff which versions you want to go live.

### 11.2 Access

- **Base URL**: the CMS API's public origin, written `https://<cms-api>` below. Curious Learning gives it to you
  (production host: **to confirm**).
- **A personal MCP token** (`crmcp_…`): a CMS user creates it on the web app's **MCP & developer tools** page
  (`/tokens`), or with `POST /api/mcp-tokens` while signed in. The value is shown **once**: keep it in a secret store,
  never in chat logs or repositories. Delete it to revoke it at once.
- **Permissions**: an `upload` token can call the read tools, reserve slugs and upload packs; an `edit` token (owned by
  an editor) can also change engine settings, version notes and gameplay data. Uploading needs only `upload`.
- One token works for both the MCP endpoint and the REST upload. (The Claude connector's own sign-in tokens work for
  MCP only, not for uploads.)

### 11.3 Reserve the engine slug

A slug is **permanent and global**: it can never be renamed, deleted or reused. Check first, then reserve:

- MCP: `engine_slugs_list`, then `engine_slugs_create` with `{ "slug": "wordgarden", "confirmed": true }`.
- REST: `GET /api/engine-slugs`, then `POST /api/engine-slugs` with the same JSON body.

For an existing game, use its registered slug; never reserve another spelling.

### 11.4 Upload the engine

All uploads go to one REST route (there is no MCP upload tool): `POST https://<cms-api>/api/content-items`,
`multipart/form-data`, with the token as `Authorization: Bearer crmcp_…`.

```sh
curl --fail-with-body -sS --max-time 900 https://<cms-api>/api/content-items \
  -H "Authorization: Bearer crmcp_<your token>" \
  -H "Idempotency-Key: wordgarden-engine-2026-12-02-1" \
  --form-string kind=engine --form-string engineSlug=wordgarden \
  --form-string "title=Word Garden" \
  --form-string "urlTemplate=https://wordgarden.example.org/?cr_lang={lang}" \
  --form-string hasCoreLevel=false \
  --form-string "versionNotes=First release" \
  -F "file=@wordgarden-core.zip;type=application/zip"
```

- Send text fields with `--form-string` and only files with `-F` (with `-F`, curl treats a value starting with `<` or
  `@` as a local file to read).
- **First upload of an engine**: `title` (at most 200 characters) and `urlTemplate` (at most 500; an absolute http(s)
  URL using `{lang}`, and `{book}` for Layout B) are required. Optional: `hasCoreLevel` (`true`/`false`, default
  `false`), `orientation` (`portrait` default, `landscape`, `auto`), `userType` (`child` default; `parent`, `both`).
- **Get the settings right the first time.** The CMS checks only their length at upload. A `urlTemplate` it cannot
  fill into an absolute URL starting with lowercase `http://` or `https://`, without spaces (a placeholder other than
  `{lang}` and `{book}`, such as `{language}`, or a `{book}` in a Layout A template), or a `userType` other than
  `child`, `parent` or `both`, is accepted with `201`, and then **every app of the engine is left out of every
  Publish**. A Layout B template without `{book}` is not refused either: it ships, and the game cannot tell which book
  to open. Only Curious Learning staff can change the settings afterwards.
- **Later uploads**: send only `kind`, `engineSlug`, `file` (and `versionNotes`). With an `upload` token you MUST NOT
  send `title`, `urlTemplate`, `userType`, `hasCoreLevel` or `orientation` again, even unchanged: the upload is refused
  with `403`. To change a setting, ask Curious Learning staff.
- `versionNotes` (optional, at most 2,000 characters) describes the version.
- **Retries**: send an `Idempotency-Key` (1 to 200 visible ASCII characters), a new one for every new file. Sending the
  same upload again with the same key never stores a second version: it answers `200` with `deduped: true`. While the
  first is still processing, the answer is `409` with `Retry-After: 5`.
- **Size and time**: at most 200 MB per ZIP. Allow a long timeout; the server drops a request it hasn't fully received
  after 5 minutes, so a 200 MB pack needs roughly 6 Mbit/s or more.
- **Answer**: `201` with `{ item, deduped, requirements, … }`: `item.id` is the new pack id; `requirements` reports
  your `asset-requirements.json` (9.3).

### 11.5 Layout B: cores

For each content unit, reserve its core slug once (permanent within the engine), then upload its ZIP:

- MCP `core_slugs_create` `{ "engineSlug": "storyplayer", "slug": "my-first-book", "confirmed": true }`, or REST
  `POST /api/core-slugs` with the same body. The engine must already be uploaded with `hasCoreLevel: true`.
- Upload: `kind=core`, `engineSlug`, `bookSlug`, optional `bookTitle` (a new book's title defaults to its slug; an
  `upload` token cannot rename an existing book), `versionNotes`, and the file.

### 11.6 Language packs

One upload per language (Layout B: per unit and language):

```sh
curl --fail-with-body -sS --max-time 900 https://<cms-api>/api/content-items \
  -H "Authorization: Bearer crmcp_<your token>" \
  -H "Idempotency-Key: wordgarden-swahili-2026-12-02-1" \
  --form-string kind=lang --form-string engineSlug=wordgarden --form-string langCode=swahili \
  -F "file=@wordgarden-lang-swahili.zip;type=application/zip" \
  -F "icon=@wordgarden-swahili.png;type=image/png"
```

- `icon` is **required** (true PNG, at most 2 MB, 4.3).
- `langCode` MUST already exist in the CMS; an unknown code is refused (ask Curious Learning to add the language).
- Layout B: add `--form-string bookSlug=<coreSlug>` (required for a 3-tier engine, refused for a 2-tier one).
- The engine MUST have been uploaded first, and, for Layout B, the core slug reserved. A language pack uploaded before
  its core ZIP is accepted, but its app cannot ship until the core ZIP is there and pinned: a game added before its core
  has no core pin and stays out of Publish until staff pin the core. Upload the core first.

### 11.7 Check your upload

- `content_items_list` / `content_items_get` (MCP, any token): every version with `newest` (the newest version of its
  slot; it no longer means that the next Publish ships it), `pinnedBy` (the manifests that pin this version, each
  `{ id, name, langCode }`; absent when none does) and `inLiveRevision` (what phones have now). A version that a
  language manifest pins is what the next Publish ships for that language.
- `game_manifests_get` with `{ "language": "<code>" }` (MCP, any token): the language's manifest. Each game shows, per
  part, the `pinned` version, the `newest` version and `newerAvailable` (a newer upload is not pinned yet); `available`
  lists the games with a ready (fully stored) language pack in that language that the manifest does not list yet. `game_manifests_list`
  lists the manifests.
- `requirements_check` (9.4) for each language you target.
- Ask Curious Learning staff to preview the app in the CMS: its in-browser preview merges your packs as the phone
  does.
- Common refusals: unknown engine slug (reserve it first), engine not uploaded yet, unknown language code, missing
  icon, `bookSlug` missing or not allowed, an `upload` token sending engine settings (403), a ZIP that breaks 7.5.

### 11.8 Delivery: Publish (Curious Learning staff only)

Phones never read the CMS API. They read static files from Curious Learning's content storage behind a CDN:

| File | What |
|---|---|
| `static/v2/index.json` | The published languages (code, names, script, direction, app count) |
| `static/v2/languages/<code>.json` | That language's apps in display order, and its `assets[]` (8.4) |
| `static/packs/<packId>/manifest.json` and `files/…` | Each pack's file list and files (7.6) |
| `static/icons/<packId>.png` | Each app's icon |

Each app in a language file has `id` (e.g. `ftm::spanish`), `engine`, `book`, `title`, `url` (your template, filled),
`orientation`, `userType`, `cacheable`, `icon` and `packs` (engine, then core, then lang, each `{ kind, id, size }`).

- **Publish** is a staff action in the CMS web app. It builds each language file from that language's manifest and
  writes the files for every active language with at least one visible app (in the manifest, switched on, nothing
  missing), then `index.json`. Your upload changes nothing on phones until staff pin it and press Publish.
- **A game's first language pack in a language** does not add the game to that language. The game is shown to staff
  as available to add. When staff add it, each part is pinned to its newest ready version (on the Apps tab, the
  newest if none is ready yet, which then shows as a problem) and the game goes to the end of the list, switched on;
  the next Publish ships it if the language is active in the CMS and nothing is missing (the engine
  and its settings: a filled URL and a user type; the core for a Layout B app; the language pack and its icon).
  Staff can switch a game off, retitle it or reorder it per language.
- **A later upload** (a new engine, core or language pack version) changes no pin, so it does not ship until staff
  move the pin to it. Today staff move a pin in one of two ways:
  - the CMS API route `PUT /api/game-manifests/<manifest id>/entries/<appKey>/pins/<kind>` with
    `{ "itemId": "<version id>" }` (an editor; `kind` is `engine`, `core` or `lang`; the version must be a stored
    version of that same part);
  - on the language's **Apps** tab in the CMS web app, by removing the game and adding it back. That pins the newest
    ready version of every part (the newest if none is ready yet, which then shows as a problem), and it moves the
    game to the end of the list: staff then move it back into place.

  A page in the CMS web app for viewing and moving pins (Git Issue #123) is planned and not built yet.
- **A pinned version cannot be deleted**: the CMS refuses with `VERSION_IS_PINNED` and names the manifests that pin it.
  Staff move the pin first. If a pinned version is gone all the same, that game shows the problem
  `pinned-version-missing` in the Publish preview, and Publish leaves the game out and ships the rest of the language;
  a language left with no visible app is not published.
- **Rollback** puts the files of an earlier revision back and changes no manifest. The next Publish after a rollback
  ships the pinned versions again, not the rolled-back ones; the Publish preview warns about it
  (`REPUBLISHES_CURRENT_PINS`, with the apps whose pinned packs differ from the live files). To keep the rolled-back
  versions, staff move the pins back first.
- After a Publish, phones pick up the new language files and download packs they don't have yet when they are online
  (how and when the parent app refreshes: **to confirm**).
- How the parent app reads these files (order, checksums, change detection, rollback, stable fields), with sample
  files: the companion document `parent-app-contract` (`GET /api/public/developer-spec/parent-app-contract`).

### 11.9 MCP tools a game team uses

Endpoint `POST https://<cms-api>/api/mcp` (Streamable HTTP, stateless, JSON), header
`Authorization: Bearer crmcp_…`, `Accept: application/json, text/event-stream`. Server name `cl-cms`.

```sh
claude mcp add --transport http cl-cms https://<cms-api>/api/mcp --header "Authorization: Bearer crmcp_<your token>"
```

| Tool | Token | Use |
|---|---|---|
| `developer_spec_get` | any | This document and the asset requirements reference |
| `engine_slugs_list`, `engine_slugs_create` | any / upload | Check and reserve engine slugs (11.3) |
| `core_slugs_list`, `core_slugs_create` | any / upload | Check and reserve core slugs (11.5) |
| `engines_list`, `engines_get`, `engines_list_cores` | any | Engines, their settings and cores |
| `content_items_list`, `content_items_get` | any | Your uploaded versions and the manifests that pin them (11.7) |
| `game_manifests_list`, `game_manifests_get` | any | The manifests and the versions they pin (11.7) |
| `requirements_get`, `requirements_check`, `requirements_list_missing` | any | Your requirements in force; a language's check (9.4); what your game still needs in a language |
| `languages_list`, `languages_get` | any | Language codes and their status |
| `library_*` reads | any | A language's library (letters, sounds, words, …) |
| `apps_list`, `app_contents_*` | any / edit | Schema apps and their gameplay data (9.1) |

Uploading, moving pins, publishing, promoting and deleting are not tools for a game team (no `game_manifests_*` tool
changes a manifest). Rate limits: 120 requests and 30 writes a minute per token
owner. The complete catalogue is in the CMS repository's `docs/mcp-tools.md`; `tools/list` shows what your token can
call.

---

## 12. Self-verification checklist

Complete every item before you upload.

### 12.1 Build

- [ ] Bundler public path is `./`; the emitted bundle has no `"/"` public path
- [ ] No `.map` files in the output
- [ ] `grep -r "src=['\"]/" build/` and `grep -r "url(/" build/` show no game-critical absolute local paths
- [ ] Language JSON has no absolute CDN URLs
- [ ] The standalone build has no feature-flag, GTM, Firebase-config or Sentry network code
- [ ] Rive: `assets/rive/` has both `rive.wasm` and `rive_fallback.wasm`, and `RuntimeLoader.setWasmUrl` is forced on `file:`
- [ ] dotLottie: runtime and `.lottie` files bundled under relative paths; bytes loaded with `loadBinary()`; failure is non-fatal
- [ ] Every image and icon is the true format its extension says (`file *.png` → `PNG image data`)
- [ ] Learner state goes through a per-child storage wrapper (section 5); device state does not

### 12.2 Offline load test

Open `build/index.html?cr_lang=<code>&cr_child_id=test-child` from `file://` in Chrome with DevTools Network set to
**Offline**:

- [ ] The loading screen clears within 10 seconds
- [ ] The game renders and plays; language content loads; audio plays
- [ ] Progress persists in `localStorage` across a reload, under `cr:test-child:…` keys
- [ ] Without `cr_child_id`, the game uses plain keys and still works
- [ ] Zero attempted network requests in the Network tab
- [ ] No JS console errors (analytics-failure warnings acceptable)
- [ ] Zero bridge errors and zero `postMessage` attempts (no container)
- [ ] dotLottie: animations play offline; a missing archive shows the fallback; repeat in a real Android Curious
  Reader WebView in airplane mode

### 12.3 ZIPs

- [ ] Engine ZIP: `index.html` at its root, no `lang/` folder, no wrapping folder
- [ ] Each language ZIP holds only `lang/<langCode>/…` (Layout B: its per-unit, per-language subtree)
- [ ] All ZIPs of one app unpack into one folder with no file overwritten
- [ ] Engine + one language unpacked together: `index.html?cr_lang=<code>` plays fully offline
- [ ] Every language has every audio file its data references
- [ ] Each ZIP: at most 200 MB, 2,000 files and 300 MiB unpacked; no symlinks, no `\ ? #` in names, no case-only clashes
- [ ] `asset-requirements.json` (if any) is valid against the reference document
- [ ] One true-PNG square icon per language pack

### 12.4 Events

- [ ] Each instrumented milestone emits exactly one well-formed `cr_event` (log the JSON string in a browser run)
- [ ] `max_score` accompanies every `score`
- [ ] Envelopes stay far below 64 KB
- [ ] In the container (with Curious Learning, Data Sync Debug on): each event appears in the app log, a replayed
  `payload_id` is stored once, events made in airplane mode sync when the device goes online

---

## 13. Quick reference (hand this to your build engineer)

1. Build a **standalone target**: public path `./`; analytics, flags and Sentry stubbed at build time; no service
   worker; no `.map` files.
2. Load every local binary with the XHR `loadBinary()` on `file://`; never `fetch` or the Cache API locally;
   `Promise.allSettled` for preloads.
3. Rive: bundle both WASMs and force `rive_fallback.wasm` on `file:`.
4. Read `cr_lang` (and `cr_book` for Layout B), `cr_user_id`, `cr_child_id` and `cr_legacy_owner` from
   `window.location.search`; ignore unknown `cr_*`.
5. Store learner state under `cr:<cr_child_id>:<key>` when `cr_child_id` is present; adopt legacy keys once, only with
   `cr_legacy_owner=1`.
6. Per-language audio under `lang/<code>/audios/`; MP3/WAV; relative paths only, in JSON too. Read levels, texts and
   phonics media from your language pack, never from the CMS API.
7. Layout A: `<engine>-core.zip` (engine, `index.html` at the root, no `lang/`) + one `<engine>-lang-<code>.zip` per
   language. Layout B adds `<engine>-book-<core>.zip` per unit and one language ZIP per (unit, language). No two ZIPs
   share a path.
8. Optional `asset-requirements.json` at the engine ZIP's root (format: the asset requirements reference).
9. Icons: true PNG, square, ≤ 2 MB, one per language pack, uploaded beside the ZIP.
10. Report through the `cr_event` bridge: fresh UUID v4 per payload, ≤ 64 KB, fire-and-forget, no-op outside the
    container, no network I/O.
11. Verify offline in Chrome from `file://` with the network set to Offline.
12. Upload: get a `crmcp_` token → reserve the engine slug (`engine_slugs_create`, permanent) → `POST
    /api/content-items` `kind=engine` (first time: `title`, `urlTemplate`, `hasCoreLevel`) → Layout B:
    `core_slugs_create` + `kind=core` per unit → `kind=lang` + `icon` per language → `content_items_list` and
    `requirements_check`.
13. No promote step, and an upload does not ship by itself: Curious Learning staff add the game to the language's
    manifest (first time) or move its pin to the new version (`pinnedBy` shows it), then press **Publish**. Nothing
    reaches phones before that.

---

## 14. To confirm

Statements Curious Learning has not verified against the current CMS and parent app. Ask before relying on them.

1. The production CMS API host (v1.11 named `https://cms.curiouslearning.net` for the previous CMS).
2. How the parent app treats two packs that contain the same path (7.4).
3. When and how the parent app refreshes the Manifest v2 files and downloads new packs (11.8).
4. How gameplay data edited in the CMS reaches a language pack, and when games stop reading it from the CMS API
   (8.5, CLT-226).
5. How a game team gets language library content (recordings, pictures, word lists) to build its language packs
   (8.3).
6. Whether the parent app still needs a `sw.js` precache list in the engine ZIP. The previous pipeline read one to
   find assets; with Manifest v2 every pack has a file manifest. Shipping an `sw.js` is harmless (it is never run).
7. The parent app's own launch parameters (`cr_user_id`, `cr_child_id`, `cr_legacy_owner`) are taken from the
   parent-app specifications of November 2026; the CMS does not set them.

---

## 15. Maintaining this spec

- **Owner**: Curious Learning engineering. The text changes in pull requests to the CMS API repository, like code.
- **Source**: `docs/game-developer-spec/game-developer-spec.md` (this file), `asset-requirements.md` and
  `parent-app-contract.md`. The API serves the merged text after each deploy: `GET /api/public/developer-spec`
  (index), `GET /api/public/developer-spec/<id>` (Markdown), and the MCP tool `developer_spec_get`.
- **Versioning**: the front matter's `version` (major.minor) and `updated` date, and a changelog entry below for every
  change. Bump the minor version for additions and corrections, the major version for a change that makes a compliant
  game non-compliant. The front matter is checked at start-up: the API refuses to start with a malformed header, a
  `**Version X · date**` line that differs from it, or no changelog entry `- **X — date**` for it.
- **Definition of done**: a feature that changes how games are built, packaged, uploaded, checked or delivered (upload
  fields, ZIP checks, slugs, Publish, the Manifest v2 files, requirements, the MCP tools listed in 11.9, launch
  parameters) updates this document in the same pull request.
- When an item in section 14 is confirmed, move the fact into its section and remove it from the list.

---

## Changelog

- **2.4 — 2026-12-21** — An engine ZIP may carry the game's `content-schema.json` (Git Issue #119): 9.1 says where, the
  limits, that the upload keeps it as a proposal an admin saves, and what the upload's `schema` answer means.
- **2.3 — 2026-12-18** — Uploads ship through the language manifests (Git Issue #121): each language's manifest pins
  the version of each part of every game, and Publish ships the pins. 11.1 and 13 item 13 drop "the newest upload
  ships on the next Publish"; 11.6 says a game cannot ship before its core; 11.7 explains `newest` (no longer what
  ships), `pinnedBy` and `game_manifests_get`; the overview and 11.8 replace "on by default" with adding a game and moving a pin (the
  API route, or removing and re-adding a game on the Apps tab, which moves it to the end; the Manifests page, Git
  Issue #123, is not built yet), `VERSION_IS_PINNED`, a missing pinned version, and the rollback warning; 11.9 lists
  `game_manifests_list` and `game_manifests_get`.
- **2.2 — 2026-12-17** — Gameplay data documents can reference syllables and sentences of the language library (issue
  #114): 8.4 lists them in the language asset set, and 8.5 names their public recording URLs.
- **2.1 — 2026-12-11** — Added the companion document `parent-app-contract` (how the parent app reads the Manifest v2
  files, with sample files); named in the header and in 11.8 (issue #87). 11.9 lists `requirements_list_missing`: what
  a game still needs in a language's library (issue #86).
- **2.0 — 2026-12-02** — Moved into the CMS API repository (CLT-131) and served publicly and through MCP. Rewritten for
  AI readers with a human orientation. Merged the parent-app compatibility spec v1.4 (adds **per-child saved state,
  `cr_child_id` / `cr_legacy_owner`**, section 5; the standalone build target, 6.2) and data-collection spec v1.1
  (child stamping, 10.6). Replaced the previous CMS's workflow with the current CMS's: no MCP upload tools
  (`upload_core_game`, `upload_book`, `upload_language_pack`, `begin_upload`, `upload_chunk`, `abort_upload` are gone;
  upload is `POST /api/content-items`); no development/production channels or `promote_content` / `demote_content`
  (the newest upload ships on the next staff Publish); `list_inventory` → `content_items_list`; slug tools renamed
  (`engine_slugs_*`, `core_slugs_*`); no manifests to curate (Manifest v2 language files, app ids `ftm::spanish`, packs
  under `static/packs/<id>/`). Added: what the CMS checks in a ZIP (7.5), the icon is required, language content and
  asset sets (section 8), schema apps and asset requirements (section 9, with the new reference document), the "to
  confirm" list.
- **1.11 — 2026-09-29** and earlier (1.0, 2026-07-08, to 1.11): the Third-Party Game Developer Specification in the
  parent-app repository (`Curious-Learning-Deploy`, `docs/third-party-game-spec.md`), for the previous CMS.
