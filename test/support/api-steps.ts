import { createHash, randomUUID } from "node:crypto";
import { mkdtempSync, readdirSync, readFileSync, rmSync } from "node:fs";
import {
  createServer,
  request as httpRequest,
  type IncomingHttpHeaders,
} from "node:http";
import { connect } from "node:net";
import { tmpdir } from "node:os";
import path from "node:path";
import { strToU8, zipSync } from "fflate";
import {
  autoBindSteps,
  loadFeature,
  type StepDefinitions,
} from "jest-cucumber";
import { sql } from "drizzle-orm";
import request, { type Response, type Test } from "supertest";
// The explicit `.js` lets Node's ES module loader find the file (ajv has no `exports` map).
import Ajv2020 from "ajv/dist/2020.js";
import {
  ftmDefinitionFixture,
  ftmEnglishStarterFixture,
  ftmSchemaFixture,
  ftmSchemaVersionFixture,
  type Definition,
} from "@/features/apps";
import type { AuditKind } from "@/features/audit-log";
import { mockDeleteGraphemeBehindGuard } from "@/features/phonics";
import {
  fixtureZip,
  solidPng,
  type ContentItemRecord,
} from "@/features/content-items";
import {
  hashToken,
  MCP_TOKEN_PREFIX,
  TOKEN_PERMISSIONS,
} from "@/features/mcp-tokens";
import { TEST_TOKEN_END } from "./mcp-token-fixture";
import { SESSION_COOKIE } from "@/features/session";
import { signToken, tokenWith, validClaims } from "./firebase-tokens";
import { MOCK_USER_HEADER, MOCK_USER_IDS, MOCK_USERS } from "@/features/users";
import { ROLES } from "@/shared/auth/auth";
import type { ErrorBody } from "@/shared/http/error-handler";
import { LOG_LEVELS } from "@/shared/http/logging";
import { mediaType } from "@/shared/http/media-types";
import {
  createV2Validator,
  iconPath,
  packManifestPath,
  type PackManifest,
} from "@/features/v2-format";
import {
  languageAppOverridesFixtures,
  pickLiveVersion,
} from "@/features/language-apps";
import { buildZip } from "./zip-fixtures";
import { eventually, hasTestDatabase, testDatabase } from "./database";
import { decodeEverything, encodedPath } from "./encoding";
import { storedLanguageManifest } from "./language-manifest";
import {
  createTestContext,
  featurePath,
  REVISIONS_TEST_NOW,
  roleFromPhrase,
  type TestContext,
  type TestObjectStore,
} from "./test-app";

/** Language pack uploads need an icon (spec 029 T008). */
const LANG_ICON = Buffer.from(solidPng("test"));

/**
 * Generic HTTP steps shared by every `*.api.feature`: sign in as a mock role (test header or a
 * real session cookie), send requests (JSON bodies as doc strings) and assert on status, errors,
 * bodies and headers.
 */
export const apiSteps: StepDefinitions = ({ given, when, then }) => {
  let ctx: TestContext;
  let identity: string | null;
  let bearer: string | null;
  let response: Response | undefined;
  /** Browser-like jar for the session cookie. */
  let cookie: string | null;
  let previousCookie: string | null;
  let tokenSequence = 0;
  /** Values remembered from responses, substituted for `{{name}}` in URLs and bodies. */
  let remembered: Record<string, string> = {};

  beforeEach(async () => {
    ctx = createTestContext();
    await ctx.ready;
    identity = null;
    bearer = null;
    response = undefined;
    cookie = null;
    previousCookie = null;
    remembered = {};
  });

  afterEach(() => {
    ctx.dispose();
  });

  const last = (): Response => {
    if (!response) throw new Error("No request has been sent yet");
    return response;
  };

  const setCookies = (): string[] => {
    const header: unknown = last().headers["set-cookie"];
    return Array.isArray(header)
      ? header.filter((c): c is string => typeof c === "string")
      : [];
  };

  const sessionSetCookie = (): string | undefined =>
    setCookies().find((c) => c.startsWith(`${SESSION_COOKIE}=`));

  /** Keeps the session cookie the way a browser would. */
  const rememberCookie = (): void => {
    const set = sessionSetCookie();
    if (set === undefined) return;
    const value = set.slice(SESSION_COOKIE.length + 1).split(";")[0] ?? "";
    previousCookie = cookie;
    cookie = value === "" ? null : value;
  };

  /**
   * Replaces `{{name}}` with a remembered value (unknown names are left as they are) and `{{pad N kB}}` with N × 1024
   * "x" characters (large JSON bodies).
   */
  const fill = (text: string): string =>
    text
      .replace(/\{\{pad (\d+) kB\}\}/g, (_match, kb: string) =>
        "x".repeat(Number(kb) * 1024),
      )
      .replace(
        /\{\{(\w+)\}\}/g,
        (match, name: string) => remembered[name] ?? match,
      );

  const send = async (
    method: string,
    url: string,
    body?: string,
    origin?: string,
    withCookie: string | null = cookie,
    headers: Record<string, string> = {},
  ): Promise<void> => {
    const agent = request(ctx.app);
    const methods: Record<string, (path: string) => Test> = {
      GET: (path) => agent.get(path),
      POST: (path) => agent.post(path),
      PATCH: (path) => agent.patch(path),
      DELETE: (path) => agent.delete(path),
      PUT: (path) => agent.put(path),
    };
    const build = methods[method];
    if (!build) throw new Error(`Unsupported method ${method}`);
    let req = build(fill(url));
    if (identity) req = req.set(MOCK_USER_HEADER, identity);
    if (bearer) req = req.set("Authorization", `Bearer ${bearer}`);
    if (origin) req = req.set("Origin", origin);
    if (withCookie) req = req.set("Cookie", `${SESSION_COOKIE}=${withCookie}`);
    for (const [name, value] of Object.entries(headers))
      req = req.set(name, value);
    // A step may give its own Content-Type (spec 032: a publish body sent as text); JSON otherwise.
    const contentType = Object.keys(headers).some(
      (name) => name.toLowerCase() === "content-type",
    )
      ? undefined
      : "application/json";
    response = await (body === undefined
      ? req
      : (contentType === undefined
          ? req
          : req.set("Content-Type", contentType)
        ).send(fill(body)));
    rememberCookie();
    expectNoUnresolvedReference(method, fill(url));
  };

  /**
   * SC-010 (spec 017): no public content document ever holds an unresolved `{ type, id }` reference. Checked on every
   * 200 from the public content endpoint in every scenario.
   */
  function expectNoUnresolvedReference(method: string, url: string): void {
    if (
      method !== "GET" ||
      !url.toLowerCase().startsWith("/api/public/contents/") ||
      response?.status !== 200
    )
      return;
    const unresolved: unknown[] = [];
    const scan = (value: unknown): void => {
      if (Array.isArray(value)) value.forEach(scan);
      else if (typeof value === "object" && value !== null) {
        const keys = Object.keys(value);
        if (keys.length === 2 && keys.includes("type") && keys.includes("id"))
          unresolved.push(value);
        Object.values(value).forEach(scan);
      }
    };
    scan(response.body);
    expect(unresolved).toEqual([]);
  }

  const field = (path: string): unknown =>
    path.split(".").reduce<unknown>((value, key) => {
      if (value === null || typeof value !== "object") return undefined;
      return (value as Record<string, unknown>)[key];
    }, last().body);

  const list = (): unknown[] => {
    const body: unknown = last().body;
    if (!Array.isArray(body))
      throw new Error(`Expected a JSON array, got ${JSON.stringify(body)}`);
    return body;
  };

  // Identity ------------------------------------------------------------------

  given(/^I am signed in as (an? \w+)$/, (phrase: string) => {
    identity = MOCK_USERS[roleFromPhrase(phrase)];
  });

  given(/^I am signed in as the unlisted user "(.*)"$/, (email: string) => {
    identity = email;
  });

  given("I am not signed in", () => {
    identity = null;
    bearer = null;
    cookie = null;
  });

  const signInWithSession = async (phrase: string): Promise<void> => {
    identity = null;
    await send(
      "POST",
      "/api/session",
      JSON.stringify({ email: MOCK_USERS[roleFromPhrase(phrase)] }),
    );
    expect(last().status).toBe(201);
  };

  given(/^I sign in with a session as (an? \w+)$/, signInWithSession);

  given(
    "I sign in with a session as an editor and one character of the cookie is changed",
    async () => {
      identity = null;
      await send(
        "POST",
        "/api/session",
        JSON.stringify({ email: MOCK_USERS.editor }),
      );
      expect(last().status).toBe(201);
      const real = cookie ?? "";
      const last1 = real.slice(-1);
      cookie = real.slice(0, -1) + (last1 === "A" ? "B" : "A");
    },
  );

  given(/^I send the session cookie "(.*)"$/, (value: string) => {
    identity = null;
    cookie = value;
  });

  given(/^"(.*)" is removed from the allowlist$/, async (email: string) => {
    await ctx.repositories.users.deactivate(email, {
      at: new Date(),
      by: MOCK_USER_IDS.admin,
    });
  });

  then(
    /^the user id "(.*)" should stand for "(.*)", (active|removed)$/,
    async (id: string, email: string, state: string) => {
      expect(await ctx.usersById([id])).toEqual([
        { id, email, active: state === "active" },
      ]);
    },
  );

  then(
    /^the response field "([^"]*)" should be a new user id$/,
    (path: string) => {
      const value = field(path);
      expect(value).toMatch(
        /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/,
      );
      expect(Object.values(MOCK_USER_IDS)).not.toContain(value);
    },
  );

  given(
    /^"(.*)" now has the role "(.*)"$/,
    async (email: string, role: string) => {
      const known = ROLES.find((r) => r === role);
      if (!known) throw new Error(`Unknown role ${role}`);
      await ctx.repositories.users.update(email, { role: known });
    },
  );

  const useBearerToken = async (
    permission: string,
    owner: string,
    endedMinutesAgo?: string,
  ): Promise<void> => {
    const known = TOKEN_PERMISSIONS.find((p) => p === permission);
    if (!known) throw new Error(`Unknown token permission ${permission}`);
    tokenSequence += 1;
    const serial = String(tokenSequence).padStart(12, "0");
    const raw = `${MCP_TOKEN_PREFIX}${serial.padStart(48, "a")}`;
    await ctx.repositories.mcpTokens.insert({
      id: `e0000000-0000-4000-8000-${serial}`,
      ownerEmail: owner,
      name: `test token ${serial}`,
      permission: known,
      tokenHash: hashToken(raw),
      last4: raw.slice(-4),
      createdAt: new Date("2026-10-01T00:00:00.000Z"),
      // Far ahead, so scenarios on the real clock never see it end (spec 070), unless the scenario ends it.
      expiresAt:
        endedMinutesAgo === undefined
          ? TEST_TOKEN_END
          : new Date(Date.now() - Number(endedMinutesAgo) * 60_000),
    });
    identity = null;
    bearer = raw;
  };

  // Git Issue #119: an app's schema proposal, as an engine upload would leave it: the ftm definition at another version.
  // "the app at the returned location" is the app a POST just created.
  let proposalAppId: string | undefined;
  given(
    /^the app (?:"(.*)"|at the returned location) has a schema proposal at version "(.*)" from upload "(.*)" of the engine "(.*)" by "(.*)"$/,
    async (
      named: string | undefined,
      version: string,
      itemId: string,
      engineSlug: string,
      by: string,
    ) => {
      const location: unknown =
        named === undefined ? last().headers["location"] : undefined;
      const appId =
        named ??
        (typeof location === "string"
          ? location.split("/").pop()
          : undefined) ??
        "";
      proposalAppId = appId;
      await ctx.repositories.schemaProposals.put({
        appId,
        contentItemId: itemId,
        engineSlug,
        definition: { ...ftmDefinitionFixture(), schemaVersion: version },
        warnings: [],
        uploadedBy: by,
        createdAt: new Date("2026-12-21T09:00:00.000Z"),
      });
    },
  );

  then("the schema proposal of that app should be gone", async () => {
    expect(proposalAppId).toBeDefined();
    expect(
      await ctx.repositories.schemaProposals.find(proposalAppId ?? ""),
    ).toBeUndefined();
  });

  given(
    /^I use a bearer "(.*)" token owned by "(.*)"$/,
    (permission: string, owner: string) => useBearerToken(permission, owner),
  );
  given(
    /^I use a bearer "(.*)" token owned by "(.*)" that ended (\d+) minutes? ago$/,
    useBearerToken,
  );

  const NINETY_DAYS_MS = 90 * 86_400_000;
  then(
    /^the response field "(.*)" should be 90 days after the response field "(.*)"$/,
    (later: string, earlier: string) => {
      const body = last().body as Record<string, string>;
      expect(
        Date.parse(body[later] ?? "") - Date.parse(body[earlier] ?? ""),
      ).toBe(NINETY_DAYS_MS);
    },
  );
  then(
    /^every item in the response list should have an "(.*)" 90 days after its "(.*)"$/,
    (later: string, earlier: string) => {
      const items = last().body as Record<string, string>[];
      expect(items.length).toBeGreaterThan(0);
      for (const item of items)
        expect(
          Date.parse(item[later] ?? "") - Date.parse(item[earlier] ?? ""),
        ).toBe(NINETY_DAYS_MS);
    },
  );

  given(/^I use the bearer credential "(.*)"$/, (raw: string) => {
    identity = null;
    bearer = raw;
  });

  // Revisions (spec 032) -------------------------------------------------------------------------------------------

  /** The credentials of the spec 032 access outlines, by name. */
  given(/^I present the credential "(.*)"$/, async (name: string) => {
    if (name === "none") {
      identity = null;
      bearer = null;
      cookie = null;
    } else if (name === "a contributor session") {
      await signInWithSession("a contributor");
    } else if (name === "an upload bearer token of the editor") {
      await useBearerToken("upload", MOCK_USERS.editor);
    } else if (name === "an editor session and an edit token of the editor") {
      await signInWithSession("an editor");
      await useBearerToken("edit", MOCK_USERS.editor);
    } else {
      throw new Error(`Unknown credential "${name}"`);
    }
  });

  /** The live (highest-version) pack of a slot, as the spec 029 builder picks it. */
  const livePack = async (
    kind: "engine" | "core" | "lang",
    engine: string,
    lang?: string,
    book = "",
  ): Promise<ContentItemRecord> => {
    const items = (
      await ctx.repositories.contentItems.findAll({
        kind,
        engineSlug: engine,
        ...(lang === undefined ? {} : { langCode: lang }),
      })
    ).filter((item) => item.bookSlug === book);
    const live = pickLiveVersion(items);
    if (!live)
      throw new Error(
        `No ${kind} pack for ${engine}${book === "" ? "" : `:${book}`}${lang === undefined ? "" : `/${lang}`}`,
      );
    return live;
  };

  // Language app overrides (spec 035) ------------------------------------------------------------------------------

  given("the language app overrides of the mock data are stored", async () => {
    await ctx.ready;
    const rows = languageAppOverridesFixtures();
    for (const row of rows)
      await ctx.repositories.languageAppOverrides.put(row);
    // #121: the language manifests are made from the app lists at the start; made again from the stored choices, as
    // the change-over makes them on a database that holds these rows.
    for (const code of new Set(rows.map((row) => row.langCode)))
      await ctx.repositories.gameManifests.deleteByLanguage(code);
    await ctx.restart();
  });

  /** #121: one part's pinned version of a game in a manifest answer (`entries[].packs[]`). */
  const pinnedIn = (key: string, kind: string): string => {
    const entries =
      (
        last().body as {
          entries?: {
            appKey: string;
            packs: { kind: string; pinned: { id: string } | null }[];
          }[];
        }
      ).entries ?? [];
    const id = entries
      .find((entry) => entry.appKey === key)
      ?.packs.find((pack) => pack.kind === kind)?.pinned?.id;
    if (id === undefined)
      throw new Error(`No pinned ${kind} version of "${key}" in the response`);
    return id;
  };

  given(
    /^I remember the pinned "(engine|core|lang)" version of the game "(.*)" in the response as "(.*)"$/,
    (kind: string, key: string, name: string) => {
      remembered[name] = pinnedIn(key, kind);
    },
  );

  then(
    /^the pinned "(engine|core|lang)" version of the game "(.*)" in the response should be the remembered "(.*)"$/,
    (kind: string, key: string, name: string) => {
      expect(pinnedIn(key, kind)).toBe(remembered[name]);
    },
  );

  given(
    /^a new version of the "([^"]*)"(?: "([^"]*)")? language pack of "([^"]*)" is uploaded(, its files not stored yet)?(?:, remembered as "([^"]*)")?$/,
    async (
      engine: string,
      book: string | undefined,
      lang: string,
      notStored: string | undefined,
      name: string | undefined,
    ) => {
      const versions = (
        await ctx.repositories.contentItems.findAll({
          kind: "lang",
          engineSlug: engine,
          langCode: lang,
        })
      ).filter((item) => item.bookSlug === (book ?? ""));
      const live = pickLiveVersion(versions);
      if (!live)
        throw new Error(`No language pack for ${engine} ${book ?? ""} ${lang}`);
      const id = randomUUID();
      // Its own (absent) stored ZIP, so deleting an older version never touches this one's.
      const files =
        notStored === undefined ? {} : { packBytes: null, packFileCount: null };
      await ctx.repositories.contentItems.insert({
        ...live,
        ...files,
        id,
        version: live.version + 1,
        storageKey: `zips/${id}.zip`,
        iconStorageKey: null,
        createdAt: new Date(),
      });
      if (name !== undefined) remembered[name] = id;
    },
  );

  /** The public files a version's upload would have written (spec 028): its manifest, two files and its icon. */
  const publicFilesOf = (id: string): string[] => [
    packManifestPath(id),
    `static/packs/${id}/files/a.png`,
    `static/packs/${id}/files/b/c.png`,
    iconPath(id),
  ];

  given(
    /^the content store holds the public files of content item "(.*)"$/,
    async (id: string) => {
      for (const key of publicFilesOf(id))
        await ctx.repositories.contentObjects.putBytes(
          key,
          Buffer.from("x"),
          "application/octet-stream",
        );
    },
  );

  then(
    /^the public files of content item "(.*)" should be gone$/,
    async (id: string) => {
      for (const key of publicFilesOf(id))
        expect(await ctx.repositories.contentObjects.exists(key)).toBe(false);
      expect(
        await ctx.repositories.contentObjects.list(`static/packs/${id}/`),
      ).toEqual([]);
    },
  );

  then(/^the content store should still hold "(.*)"$/, async (key: string) => {
    expect(await ctx.repositories.contentObjects.exists(key)).toBe(true);
  });

  then(
    /^content item "(.*)" should (not be|be) a pending pack deletion(?: by "(.*)")?$/,
    async (id: string, how: string, by: string | undefined) => {
      const row = (await ctx.repositories.pendingPackDeletions.findAll()).find(
        (candidate) => candidate.itemId === id,
      );
      if (how === "not be") expect(row).toBeUndefined();
      else
        expect(row).toMatchObject({
          itemId: id,
          ...(by === undefined ? {} : { deletedBy: by }),
        });
    },
  );

  // #124: an Apps tab change writes the language manifest and nothing else.
  then(
    /^the stored language manifest of "(.*)" should list "(.*)", by "(.*)"$/,
    async (code: string, games: string, by: string) => {
      expect(
        await storedLanguageManifest(ctx.repositories.gameManifests, code),
      ).toEqual({ games: games.split(", "), by });
    },
  );

  /** `ftm`, or a book app `crwp:the-cat` (spec 036 adds books: its core pack is made ready too). */
  given(
    /^the language "(.*)" can be published with the app "(.*)"$/,
    async (lang: string, app: string) => {
      const [engine = "", book = ""] = app.split(":");
      const enginePack = await livePack("engine", engine);
      const corePack =
        book === ""
          ? undefined
          : await livePack("core", engine, undefined, book);
      const langPack = await livePack("lang", engine, lang, book);
      // Packs extracted since spec 028 have their sizes; the language pack has its icon in the content store.
      await ctx.repositories.contentItems.insert({
        ...enginePack,
        packBytes: 300,
        packFileCount: 3,
      });
      if (corePack)
        await ctx.repositories.contentItems.insert({
          ...corePack,
          packBytes: 200,
          packFileCount: 2,
        });
      await ctx.repositories.contentItems.insert({
        ...langPack,
        packBytes: 100,
        packFileCount: 2,
        iconBytes: 2,
        iconSha256: "a".repeat(64),
      });
      const keys = [
        packManifestPath(enginePack.id),
        packManifestPath(langPack.id),
        iconPath(langPack.id),
      ];
      if (corePack) keys.push(packManifestPath(corePack.id));
      for (const key of keys)
        await ctx.repositories.contentObjects.putBytes(
          key,
          Buffer.from("{}"),
          "application/json",
        );
    },
  );

  // #121: a version uploaded after the start is not pinned by any language manifest; ready, its pack manifest stored.
  given(
    /^a new ready version of the "(.*)" engine pack is uploaded as "(.*)"$/,
    async (engine: string, name: string) => {
      const live = await livePack("engine", engine);
      const id = randomUUID();
      await ctx.repositories.contentItems.insert({
        ...live,
        id,
        version: live.version + 1,
        storageKey: `zips/${id}.zip`,
        packBytes: 300,
        packFileCount: 3,
        createdAt: new Date(),
      });
      await ctx.repositories.contentObjects.putBytes(
        packManifestPath(id),
        Buffer.from("{}"),
        "application/json",
      );
      remembered[name] = id;
    },
  );

  given(
    /^the content item remembered as "(.*)" is gone$/,
    async (name: string) => {
      const id = remembered[name];
      if (id === undefined) throw new Error(`Nothing remembered as "${name}"`);
      expect(await ctx.repositories.contentItems.deleteByIds([id])).toBe(1);
    },
  );

  given(
    /^the pack manifest of the "(.*)" "(.*)" (lang|engine) pack is missing from the content store$/,
    async (lang: string, engine: string, kind: string) => {
      const pack =
        kind === "lang"
          ? await livePack("lang", engine, lang)
          : await livePack("engine", engine);
      await ctx.repositories.contentObjects.delete(packManifestPath(pack.id));
    },
  );

  given("the CDN purger fails", () => {
    ctx.cdn.fail("timeout");
  });

  then(
    "the CDN purger should have been asked to clear:",
    (rows: { path: string }[]) => {
      expect(ctx.cdn.purges.at(-1)).toEqual(rows.map((row) => row.path));
    },
  );

  /** Issue #111 review: one language's library reads fail (as a registry defect would), the others work. */
  given(/^the library of "(.*)" fails to list its assets$/, (lang: string) => {
    const library = ctx.repositories.library;
    const listAssets = library.listAssets.bind(library);
    library.listAssets = (code) =>
      code === lang
        ? Promise.reject(new Error("the registry failed on purpose"))
        : listAssets(code);
  });

  given(/^the library snapshots of "(.*)" fail to load$/, (lang: string) => {
    const snapshots = ctx.repositories.library.snapshots;
    const latest = snapshots.latest.bind(snapshots);
    snapshots.latest = (code) =>
      code === lang
        ? Promise.reject(new Error("the snapshots failed on purpose"))
        : latest(code);
  });

  /** Git Issue #63: audit entries by the editor, stored through the repository (each lists the language "es"). */
  given("the audit log holds:", async (rows: Record<string, string>[]) => {
    for (const row of rows) {
      await ctx.repositories.auditLog.append({
        id: row["id"] ?? "",
        kind: row["kind"] as AuditKind,
        outcome: row["outcome"] as "succeeded" | "failed",
        at: new Date(row["at"] ?? ""),
        actorUserId: MOCK_USER_IDS.editor,
        actorEmail: MOCK_USERS.editor,
        revision: row["revision"] ? Number(row["revision"]) : null,
        rollbackOf: row["rollbackOf"] ? Number(row["rollbackOf"]) : null,
        languages: ["es"],
        manifests: [],
        reason:
          row["outcome"] === "failed"
            ? { code: "MISSING_FILES", message: "A file is missing" }
            : null,
        // #118: a `change` row names its operation and records (a session's change of `/api/words/<first record>`).
        ...(row["kind"] === "change"
          ? {
              via: "session" as const,
              operation: row["operation"] ?? "",
              path: `/api/words/${(row["records"] ?? "").split(", ")[0] ?? ""}`,
              status: 200,
              records: (row["records"] ?? "").split(", "),
            }
          : {
              via: null,
              operation: null,
              path: null,
              status: null,
              records: [],
            }),
      });
    }
  });

  given("the audit store refuses every write", () => {
    ctx.repositories.auditLog.append = () =>
      Promise.reject(new Error("the audit store failed on purpose"));
  });

  // Git Issue #118 review: a change to a person names them by user id; their email is not kept.
  then(
    /^every change entry should name "(.*)" by their user id$/,
    async (email: string) => {
      const user = await ctx.repositories.users.findByEmail(email);
      expect(user).toBeDefined();
      const rows = (
        await ctx.repositories.auditLog.findPage({
          kind: "change",
          limit: 50,
          offset: 0,
        })
      ).rows;
      expect(rows.length).toBeGreaterThan(0);
      expect(rows.map((row) => row.records)).toEqual(
        rows.map(() => [user?.id]),
      );
    },
  );

  given("the audit store never answers", () => {
    ctx.repositories.auditLog.append = () => new Promise(() => undefined);
  });

  then(
    /^an error log line "(.*)" should hold a "(.*)" entry that "(.*)" for revision (\d+)$/,
    (msg: string, kind: string, outcome: string, revision: string) => {
      const lines = ctx.logs
        .map(
          (line) =>
            JSON.parse(line) as {
              level?: string;
              msg?: string;
              entry?: Record<string, unknown>;
              err?: unknown;
            },
        )
        .filter((line) => line.level === "error" && line.msg === msg);
      expect(lines).toHaveLength(1);
      expect(lines[0]?.entry).toMatchObject({
        kind,
        outcome,
        revision: Number(revision),
        actorUserId: MOCK_USER_IDS.editor,
      });
      expect(lines[0]?.err).toMatchObject({
        message: "the audit store failed on purpose",
      });
    },
  );

  given(
    /^a publish started by "(.*)" (?:(\d+) minutes ago )?is running$/,
    async (email: string, minutes: string | undefined) => {
      const startedAt = new Date(
        REVISIONS_TEST_NOW.getTime() - Number(minutes ?? "0") * 60_000,
      );
      const result = await ctx.repositories.revisions.start({
        startedBy: email,
        bucket: "memory",
        startedAt,
        staleBefore: new Date(0),
      });
      expect(result.started).toBe(true);
    },
  );

  then(
    /^the content store should hold "(.*)" typed "(.*)" with Cache-Control "(.*)"$/,
    async (key: string, type: string, cacheControl: string) => {
      expect(
        await ctx.repositories.contentObjects.get(fill(key)),
      ).toMatchObject({ contentType: type, cacheControl });
    },
  );

  // #122: a language manifest put in a state directly (as a promote or a Publish would leave it).
  given(
    /^the language manifest of "(.*)" is in "(development|qa|production)"$/,
    async (code: string, state: "development" | "qa" | "production") => {
      const manifest =
        await ctx.repositories.gameManifests.findLanguageManifest(code);
      if (!manifest) throw new Error(`"${code}" has no language manifest`);
      await ctx.repositories.gameManifests.write(manifest.id, (current) =>
        Promise.resolve({
          manifest: { ...current.manifest, state },
          entries: current.entries,
        }),
      );
    },
  );

  // #122: nothing written under a prefix (the live files after a promote, the QA location after a refusal).
  then(
    /^the content store should hold nothing under "(.*)"$/,
    async (prefix: string) => {
      expect(await ctx.repositories.contentObjects.list(prefix)).toEqual([]);
    },
  );

  then(
    /^the content store file "(.*)" should have revision (\d+)$/,
    async (key: string, revision: string) => {
      const object = await ctx.repositories.contentObjects.get(key);
      if (!object) throw new Error(`The content store has no ${key}`);
      expect(
        (
          JSON.parse(Buffer.from(object.bytes).toString("utf8")) as {
            revision: unknown;
          }
        ).revision,
      ).toBe(Number(revision));
    },
  );

  then(
    /^the content store file "(.*)" should list (\d+) assets, the first (.+)$/,
    async (key: string, count: string, first: string) => {
      const object = await ctx.repositories.contentObjects.get(key);
      if (!object) throw new Error(`The content store has no ${key}`);
      const { assets } = JSON.parse(
        Buffer.from(object.bytes).toString("utf8"),
      ) as { assets?: unknown[] };
      expect(assets).toHaveLength(Number(count));
      expect(assets?.[0]).toEqual(JSON.parse(first) as unknown);
    },
  );

  const storedField = async (key: string, path: string): Promise<unknown> => {
    const object = await ctx.repositories.contentObjects.get(fill(key));
    if (!object) throw new Error(`The content store has no ${key}`);
    return path
      .split(".")
      .reduce<unknown>(
        (at, part) =>
          at !== null && typeof at === "object"
            ? (at as Record<string, unknown>)[part]
            : undefined,
        JSON.parse(Buffer.from(object.bytes).toString("utf8")),
      );
  };

  then(
    /^the content store file "(.*)" field "(.*)" should (not )?equal (.+)$/,
    async (
      key: string,
      path: string,
      not: string | undefined,
      json: string,
    ) => {
      const value = await storedField(key, path);
      if (not === undefined) expect(value).toEqual(JSON.parse(json) as unknown);
      else expect(value).not.toEqual(JSON.parse(json) as unknown);
    },
  );

  then(
    /^the content store file "(.*)" field "(.*)" should (not )?be the remembered "(.*)"$/,
    async (
      key: string,
      path: string,
      not: string | undefined,
      name: string,
    ) => {
      const value = await storedField(key, path);
      if (remembered[name] === undefined)
        throw new Error(`Nothing remembered as "${name}"`);
      if (not === undefined) expect(value).toBe(remembered[name]);
      else expect(value).not.toBe(remembered[name]);
    },
  );

  then(/^the content store should not hold "(.*)"$/, async (key: string) => {
    expect(await ctx.repositories.contentObjects.exists(fill(key))).toBe(false);
  });

  then(
    /^the content store index should list the languages "(.*)"$/,
    async (codes: string) => {
      const object = await ctx.repositories.contentObjects.get(
        "static/v2/index.json",
      );
      if (!object)
        throw new Error("The content store has no static/v2/index.json");
      const index = JSON.parse(Buffer.from(object.bytes).toString("utf8")) as {
        languages: { code: string }[];
      };
      expect(index.languages.map((language) => language.code)).toEqual(
        codes.split(", "),
      );
    },
  );

  then(
    /^revision (\d+) should have recorded the error "(.*)" with the failed path "(.*)" and the written files "(.*)"$/,
    async (
      number: string,
      code: string,
      failedPath: string,
      written: string,
    ) => {
      const error = (
        await ctx.repositories.revisions.findByNumber(Number(number))
      )?.error;
      expect(error?.code).toBe(code);
      expect(error?.details).toMatchObject({
        failedPath,
        written: written.split(", "),
      });
    },
  );

  then("the content store should hold no v2 file", async () => {
    for (const key of [
      "static/v2/index.json",
      "static/v2/languages/en.json",
      "static/v2/languages/es.json",
    ]) {
      expect(await ctx.repositories.contentObjects.exists(key)).toBe(false);
    }
  });

  then(/^there should be no revision (\d+)$/, async (number: string) => {
    expect(
      await ctx.repositories.revisions.findByNumber(Number(number)),
    ).toBeUndefined();
  });

  then("there should be no revision", async () => {
    expect(await ctx.repositories.revisions.findByNumber(1)).toBeUndefined();
  });

  then(
    /^revision (\d+) should be "(running|published|failed)"$/,
    async (number: string, state: string) => {
      expect(
        (await ctx.repositories.revisions.findByNumber(Number(number)))?.state,
      ).toBe(state);
    },
  );

  let notedObjects: string[] = [];

  given(
    /^I note the stored files of content item "(.*)"$/,
    async (id: string) => {
      const row = await ctx.repositories.contentItems.findById(id);
      if (!row) throw new Error(`No content item ${id}`);
      notedObjects = [
        row.storageKey,
        ...(row.iconStorageKey ? [row.iconStorageKey] : []),
      ];
      for (const key of notedObjects)
        expect(await ctx.repositories.objects.exists(key)).toBe(true);
    },
  );

  given(
    /^the stored files of content item "(.*)" are deleted$/,
    async (id: string) => {
      const row = await ctx.repositories.contentItems.findById(id);
      if (!row) throw new Error(`No content item ${id}`);
      await ctx.repositories.objects.delete(row.storageKey);
    },
  );

  then("the noted stored files should be gone", async () => {
    expect(notedObjects.length).toBeGreaterThan(0);
    for (const key of notedObjects)
      expect(await ctx.repositories.objects.exists(key)).toBe(false);
  });

  given("the server does not use mock authentication", async () => {
    ctx = createTestContext({ authProvider: "firebase" });
    await ctx.ready;
  });

  // Firebase sign-in (spec 012) ---------------------------------------------

  /** The last ID token sent, to prove it never reaches a log line. */
  let idToken: string | undefined;

  const useFirebase = async (options: {
    firebaseTenantId?: string;
    rateLimits?: { enabled: true; max: number; authMax: number };
    secureCookies?: boolean;
  }) => {
    ctx = createTestContext({ authProvider: "firebase", ...options });
    await ctx.ready;
  };

  given("the server uses Firebase auth", () => useFirebase({}));

  given("the server uses Firebase auth with production cookies", () =>
    useFirebase({ secureCookies: true }),
  );

  then("the session cookie should be Secure", () => {
    expect(sessionSetCookie()).toMatch(/; Secure/i);
  });

  when(
    /^I sign in with a Firebase token for "([^"]*)" and an extra field$/,
    async (email: string) => {
      identity = null;
      idToken = signToken(validClaims(email));
      await send("POST", "/api/session", JSON.stringify({ idToken, email }));
    },
  );

  given(
    /^the server uses Firebase auth with the tenant "(.*)"$/,
    (tenant: string) => useFirebase({ firebaseTenantId: tenant }),
  );

  given(
    /^the server uses Firebase auth with (\d+) sign-ins per minute$/,
    (authMax: string) =>
      useFirebase({
        rateLimits: { enabled: true, max: 1000, authMax: Number(authMax) },
      }),
  );

  given("the server starts as the test deployment", async () => {
    ctx = createTestContext({ seedTestAllowlist: true });
    await ctx.ready;
  });

  given("the server uses mock authentication", async () => {
    ctx = createTestContext({ authProvider: "mock" });
    await ctx.ready;
  });

  given("Google's signing keys cannot be fetched", () => {
    ctx.firebaseKeys.fail("network");
  });

  const signInWithToken = async (token: string): Promise<void> => {
    identity = null;
    idToken = token;
    await send("POST", "/api/session", JSON.stringify({ idToken: token }));
  };

  when(/^I sign in with a Firebase token for "([^"]*)"$/, (email: string) =>
    signInWithToken(signToken(validClaims(email))),
  );

  given(
    /^I have signed in with a Firebase token for "([^"]*)"$/,
    async (email: string) => {
      await signInWithToken(signToken(validClaims(email)));
      expect(last().status).toBe(201);
    },
  );

  when(
    /^I sign in with a Firebase token for "([^"]*)" from origin "([^"]*)"$/,
    async (email: string, origin: string) => {
      identity = null;
      idToken = signToken(validClaims(email));
      await send("POST", "/api/session", JSON.stringify({ idToken }), origin);
    },
  );

  when(
    /^I sign in with a Firebase token for "([^"]*)" with (.*)$/,
    (email: string, phrase: string) =>
      signInWithToken(tokenWith(phrase, email)),
  );

  then("no log line should contain the ID token", () => {
    expect(idToken).toBeDefined();
    expect(ctx.logs.length).toBeGreaterThan(0);
    for (const piece of (idToken ?? "").split("."))
      expect(ctx.logs.filter((line) => line.includes(piece))).toEqual([]);
  });

  then(/^the response should not have the field "(.*)"$/, (name: string) => {
    expect(Object.keys(last().body as object)).not.toContain(name);
  });

  given("the server does not honour the test identity header", async () => {
    ctx = createTestContext({ testIdentityHeader: false });
    await ctx.ready;
  });

  given(
    /^I remember the response field "([^"]*)" as "([^"]*)"$/,
    (path: string, name: string) => {
      const value = field(path);
      if (typeof value !== "string" && typeof value !== "number")
        throw new Error(`No value at ${path} to remember`);
      remembered[name] = String(value);
    },
  );

  // Requests ------------------------------------------------------------------

  when(
    /^I (GET|DELETE|POST|PATCH) "([^"]*)"$/,
    async (method: string, url: string) => {
      await send(method, url);
    },
  );

  // Git Issue #160: some entries are written in the background (a refused bearer token's audit entry, #63), so a read
  // straight after can come too early. The GET is sent again, every 50 ms for up to 3 s, until the field holds the
  // value; the next steps read that last answer. It still fails, with the value last read, when the value never comes.
  // The expected value is parsed once, before the wait; the check carries the answer's status on both sides, so a
  // failure shows it (a 401 or 500 reads as such) without the step asking for any status.
  when(
    /^I GET "([^"]*)" until the response field "(.*)" equals (.+)$/,
    async (url: string, path: string, json: string) => {
      const expected: unknown = JSON.parse(fill(json));
      await eventually(async () => {
        await send("GET", url);
        const status = response?.status;
        expect({ status, [path]: field(path) }).toEqual({
          status,
          [path]: expected,
        });
      });
    },
  );

  when(
    /^I (POST|PATCH) "([^"]*)" as "([^"]*)" with:$/,
    async (method: string, url: string, type: string, body: string) => {
      await send(method, url, body, undefined, cookie, {
        "Content-Type": type,
      });
    },
  );

  when(
    /^I (POST|PATCH) "([^"]*)" with:$/,
    async (method: string, url: string, body: string) => {
      await send(method, url, body);
    },
  );

  when(
    /^I send (GET|POST|PATCH|PUT|DELETE) "([^"]*)" with the body (.+)$/,
    async (method: string, url: string, body: string) => {
      await send(method, url, body === "none" ? undefined : body);
    },
  );

  // Spec 068: a change sent with an Origin header (and optionally the Host it is sent to).
  const fromOrigin = (
    origin: string,
    host: string | undefined,
  ): [string | undefined, Record<string, string>] =>
    origin === "none"
      ? [undefined, host ? { Host: host } : {}]
      : [origin, host ? { Host: host } : {}];

  when(
    /^I (DELETE|POST|PATCH|PUT) "([^"]*)" from origin "([^"]*)"(?: to host "([^"]*)")?$/,
    async (method: string, url: string, origin: string, host?: string) => {
      const [value, headers] = fromOrigin(origin, host);
      await send(method, url, undefined, value, cookie, headers);
    },
  );

  when(
    /^I (POST|PATCH|PUT) "([^"]*)" from origin "([^"]*)"(?: to host "([^"]*)")? with:$/,
    async (
      method: string,
      url: string,
      origin: string,
      ...rest: (string | undefined)[]
    ) => {
      const body = rest[rest.length - 1] ?? "";
      const host = rest.length > 1 ? rest[0] : undefined;
      const [value, headers] = fromOrigin(origin, host);
      await send(method, url, body, value, cookie, headers);
    },
  );

  // Git Issue #68 review: the request arrived over HTTPS at a proxy (X-Forwarded-Proto, honoured with trust proxy).
  when(
    /^I (POST|PATCH|PUT) "([^"]*)" from origin "([^"]*)" to host "([^"]*)" forwarded as (https|http) with:$/,
    async (
      method: string,
      url: string,
      origin: string,
      host: string,
      proto: string,
      body: string,
    ) => {
      await send(method, url, body, origin, cookie, {
        Host: host,
        "X-Forwarded-Proto": proto,
      });
    },
  );

  when(
    /^I (POST|PATCH|PUT) "([^"]*)" with the header "([^"]*)" set to "([^"]*)" and the body:$/,
    async (
      method: string,
      url: string,
      name: string,
      value: string,
      body: string,
    ) => {
      await send(method, url, body, undefined, cookie, { [name]: value });
    },
  );

  when(
    /^I sign in from origin "(.*)" with:$/,
    async (origin: string, body: string) => {
      await send("POST", "/api/session", body, origin);
    },
  );

  when("I sign in with:", async (body: string) => {
    await send("POST", "/api/session", body);
  });

  when(
    /^I GET "([^"]*)" with the session cookie named "([^"]*)"$/,
    async (url: string, name: string) => {
      const value = cookie ?? "";
      await send("GET", url, undefined, undefined, null, {
        Cookie: `${name}=${value}`,
      });
    },
  );

  given(/^I remember the session cookie as "([^"]*)"$/, (name: string) => {
    if (!cookie) throw new Error("No session cookie to remember");
    remembered[name] = cookie;
  });

  when(
    /^I (GET|DELETE|POST|PATCH) "([^"]*)" with only the session cookie "([^"]*)"$/,
    async (method: string, url: string, name: string) => {
      const [savedIdentity, savedBearer] = [identity, bearer];
      [identity, bearer] = [null, null];
      try {
        await send(method, url, undefined, undefined, remembered[name] ?? null);
      } finally {
        [identity, bearer] = [savedIdentity, savedBearer];
      }
    },
  );

  when(
    /^I (GET|DELETE|POST|PATCH) "([^"]*)" with the previous session cookie$/,
    async (method: string, url: string) => {
      await send(method, url, undefined, undefined, previousCookie);
    },
  );

  // Media files (spec 009): multipart PUT with a chosen part type and size, binary GET, object store checks -------

  /** The first bytes of each accepted audio format (what the server's content check looks for). */
  const AUDIO_HEADERS: Record<string, number[]> = {
    "audio/mpeg": [0x49, 0x44, 0x33, 0x04, 0, 0, 0, 0, 0, 0, 0, 0],
    "audio/wav": [
      0x52, 0x49, 0x46, 0x46, 0x24, 0, 0, 0, 0x57, 0x41, 0x56, 0x45,
    ],
    "audio/ogg": [0x4f, 0x67, 0x67, 0x53, 0, 2, 0, 0, 0, 0, 0, 0],
    "audio/webm": [0x1a, 0x45, 0xdf, 0xa3, 0x9f, 0x42, 0x86, 0x81, 0, 0, 0, 0],
  };

  /** The first bytes of each accepted image format (the server checks them too, Git Issue #149). */
  const IMAGE_HEADERS: Record<string, number[]> = {
    "image/png": [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a],
    "image/jpeg": [0xff, 0xd8, 0xff, 0xe0],
    "image/webp": [
      0x52, 0x49, 0x46, 0x46, 0x24, 0, 0, 0, 0x57, 0x45, 0x42, 0x50,
    ],
  };

  /** The bytes of the last media upload, to compare with what a GET returns. */
  let lastMedia: Buffer | undefined;

  /** Deterministic bytes: a size and a type give the same content every time. */
  const mediaBytes = (
    contentType: string,
    size: number,
    contentOf = contentType,
  ): Buffer => {
    const body = Array.from(
      { length: size },
      (_, i) => (i * 31 + contentType.length * 7) % 256,
    );
    // Audio and image files start with the real header of their format (the server checks it); other types are opaque bytes.
    const header =
      AUDIO_HEADERS[mediaType("audio", contentOf)?.contentType ?? ""] ??
      IMAGE_HEADERS[mediaType("image", contentOf)?.contentType ?? ""] ??
      [];
    return Buffer.from(
      [...header, ...body.slice(header.length)].slice(0, Math.max(size, 0)),
    );
  };

  const putMedia = async (
    url: string,
    field: string,
    contentType: string,
    size: number,
    filename: string,
    contentOf = contentType,
  ): Promise<void> => {
    let req = request(ctx.app).put(fill(url));
    if (identity) req = req.set(MOCK_USER_HEADER, identity);
    if (bearer) req = req.set("Authorization", `Bearer ${bearer}`);
    if (cookie) req = req.set("Cookie", `${SESSION_COOKIE}=${cookie}`);
    lastMedia = mediaBytes(contentType, size, contentOf);
    response = await req.attach(field, lastMedia, { filename, contentType });
  };

  when(
    /^I PUT a "([^"]*)" file of (\d+) bytes to "([^"]*)"$/,
    async (contentType: string, size: string, url: string) => {
      await putMedia(url, "file", contentType, Number(size), "upload.bin");
    },
  );

  when(
    /^I PUT a "([^"]*)" file with "([^"]*)" content to "([^"]*)"$/,
    async (contentType: string, contentOf: string, url: string) => {
      await putMedia(url, "file", contentType, 64, "upload.bin", contentOf);
    },
  );

  when(
    /^I PUT a "([^"]*)" file to "([^"]*)"$/,
    async (contentType: string, url: string) => {
      await putMedia(url, "file", contentType, 64, "upload.bin");
    },
  );

  when(
    /^I PUT a "([^"]*)" file as the field "([^"]*)" to "([^"]*)"$/,
    async (contentType: string, field: string, url: string) => {
      await putMedia(url, field, contentType, 64, "upload.bin");
    },
  );

  when(
    /^I PUT an empty "([^"]*)" file to "([^"]*)"$/,
    async (contentType: string, url: string) => {
      await putMedia(url, "file", contentType, 0, "empty.bin");
    },
  );

  when(
    /^I PUT a multipart form without a file to "([^"]*)"$/,
    async (url: string) => {
      let req = request(ctx.app).put(fill(url));
      if (identity) req = req.set(MOCK_USER_HEADER, identity);
      response = await req.field("note", "no file here");
    },
  );

  /** A binary GET: as the signed-in identity, or anonymously (no identity, token or cookie) with extra headers. */
  const getFile = async (
    url: string,
    anonymous: boolean,
    headers: Record<string, string> = {},
  ): Promise<void> => {
    let req = request(ctx.app).get(fill(url));
    if (identity && !anonymous) req = req.set(MOCK_USER_HEADER, identity);
    for (const [name, value] of Object.entries(headers))
      req = req.set(name, fill(value));
    response = await req.buffer(true).parse((res, done) => {
      const chunks: Buffer[] = [];
      res.on("data", (chunk: Buffer) => chunks.push(chunk));
      res.on("end", () => {
        done(null, Buffer.concat(chunks));
      });
    });
  };

  when(/^I GET the file "([^"]*)"$/, async (url: string) => {
    await getFile(url, false);
  });

  when(
    /^I GET the file "([^"]*)" without credentials(?: from origin "([^"]*)")?(?: with the header "([^"]*)" set to "(.*)")?$/,
    async (url: string, origin?: string, name?: string, value?: string) => {
      const headers: Record<string, string> = {};
      if (origin) headers["Origin"] = origin;
      if (name !== undefined && value !== undefined)
        headers[name] = value.replace(/\\"/g, '"');
      await getFile(url, true, headers);
    },
  );

  when(
    /^I GET the file at the response field "([^"]*)" without credentials$/,
    async (path: string) => {
      const link = field(path);
      if (typeof link !== "string")
        throw new Error(
          `The response field "${path}" is not a URL: ${JSON.stringify(link)}`,
        );
      const url = new URL(link);
      await getFile(`${url.pathname}${url.search}`, true);
    },
  );

  then(
    /^the response field "([^"]*)" should end with "([^"]*)"$/,
    (path: string, suffix: string) => {
      expect(String(field(path)).endsWith(fill(suffix))).toBe(true);
    },
  );

  when(/^I send HEAD "([^"]*)" without credentials$/, async (url: string) => {
    response = await request(ctx.app).head(fill(url));
  });

  then("the response should have no body bytes", () => {
    const body: unknown = last().body;
    expect(Buffer.isBuffer(body) ? body.length : 0).toBe(0);
    expect(last().text).toBeFalsy();
  });

  /** A GET whose path is sent byte for byte (supertest resolves `..` and would never send it). */
  let raw:
    { status: number; headers: IncomingHttpHeaders; body: Buffer } | undefined;

  when(
    /^I GET the raw path "([^"]*)" without credentials from origin "([^"]*)"$/,
    async (rawPath: string, origin: string) => {
      const server = createServer(ctx.app);
      await new Promise<void>((done) => server.listen(0, "127.0.0.1", done));
      try {
        const address = server.address();
        if (address === null || typeof address === "string")
          throw new Error("No port");
        raw = await new Promise((resolve, reject) => {
          const req = httpRequest(
            {
              host: "127.0.0.1",
              port: address.port,
              path: fill(rawPath),
              method: "GET",
              headers: { Origin: origin },
            },
            (res) => {
              const chunks: Buffer[] = [];
              res.on("data", (chunk: Buffer) => chunks.push(chunk));
              res.on("end", () => {
                resolve({
                  status: res.statusCode ?? 0,
                  headers: res.headers,
                  body: Buffer.concat(chunks),
                });
              });
            },
          );
          req.on("error", reject);
          req.end();
        });
      } finally {
        await new Promise<void>((done) =>
          server.close(() => {
            done();
          }),
        );
      }
    },
  );

  then(/^the raw response status should be (\d+)$/, (status: string) => {
    expect(raw?.status).toBe(Number(status));
  });

  then(
    /^the raw response header "([^"]*)" should be "([^"]*)"$/,
    (name: string, value: string) => {
      expect(raw?.headers[name.toLowerCase()]).toBe(value);
    },
  );

  then("the file body should be empty", () => {
    const body: unknown = last().body;
    expect(Buffer.isBuffer(body) ? body.length : 0).toBe(0);
    expect(last().headers["content-length"] ?? "0").toBe("0");
  });

  then(
    /^the response header "([^"]*)" should be the SHA-256 of the uploaded bytes$/,
    (name: string) => {
      if (!lastMedia) throw new Error("Nothing was uploaded");
      expect(last().headers[name.toLowerCase()]).toBe(
        `"${createHash("sha256").update(lastMedia).digest("base64url")}"`,
      );
    },
  );

  given(
    /^I remember the response header "([^"]*)" as "([^"]*)"$/,
    (name: string, key: string) => {
      const value: unknown = last().headers[name.toLowerCase()];
      if (typeof value !== "string")
        throw new Error(`The last response had no ${name} header`);
      remembered[key] = value;
    },
  );

  then(
    /^the response header "([^"]*)" should (be|differ from) the remembered "([^"]*)"$/,
    (name: string, how: string, key: string) => {
      const value = remembered[key];
      if (value === undefined)
        throw new Error(`Nothing remembered as "${key}"`);
      if (how === "be") expect(last().headers[name.toLowerCase()]).toBe(value);
      else expect(last().headers[name.toLowerCase()]).not.toBe(value);
    },
  );

  given(
    /^the object store is the (memory|local|gcs) driver$/,
    async (driver: TestObjectStore) => {
      ctx.dispose();
      ctx = createTestContext({ objectStore: driver });
      await ctx.ready;
    },
  );

  then("the response body should be the uploaded bytes", () => {
    if (!lastMedia) throw new Error("Nothing was uploaded");
    expect(Buffer.compare(last().body as Buffer, lastMedia)).toBe(0);
  });

  /** Reads of the object store since "the object store counts its reads" (snapshots must never read audio, spec 019 R8). */
  let objectReads = 0;
  given("the object store counts its reads", () => {
    objectReads = 0;
    const store = ctx.repositories.objects;
    const read = store.get.bind(store);
    store.get = (key) => {
      objectReads += 1;
      return read(key);
    };
  });

  then(/^the object store should have been read (\d+) times$/, (n: string) => {
    expect(objectReads).toBe(Number(n));
  });

  then(
    /^the object store should (not )?hold "([^"]*)"$/,
    async (not: string | undefined, key: string) => {
      expect(await ctx.repositories.objects.exists(fill(key))).toBe(!not);
    },
  );

  /** The stored file fingerprint (spec 019 R8) of a word's audio, a sound's audio or a grapheme's image, by id. */
  const storedFingerprint = async (
    kind: string,
    id: string,
  ): Promise<string | null | undefined> => {
    if (kind === "word")
      return (await ctx.repositories.phonics.findWord(fill(id)))
        ?.audioFingerprint;
    if (kind === "sound")
      return (await ctx.repositories.phonics.findSound(fill(id)))
        ?.audioFingerprint;
    if (kind === "syllable")
      return (await ctx.repositories.library.syllables.find(fill(id)))
        ?.audioFingerprint;
    if (kind === "sentence")
      return (await ctx.repositories.library.sentences.find(fill(id)))
        ?.audioFingerprint;
    return (await ctx.repositories.phonics.findGrapheme(fill(id)))
      ?.imageFingerprint;
  };

  then(
    /^the stored fingerprint of the (word|sound|grapheme|syllable|sentence) "([^"]*)" should be (none|set)$/,
    async (kind: string, id: string, state: string) => {
      const value = await storedFingerprint(kind, id);
      if (state === "none") expect(value).toBeNull();
      else expect(value).toMatch(/^[0-9a-f]{64}$/);
    },
  );

  /** The stored byte size (CLT-130) of a word's audio, a sound's audio, a syllable's or sentence's audio or a grapheme's image. */
  const storedSize = async (
    kind: string,
    id: string,
  ): Promise<number | null | undefined> => {
    if (kind === "word")
      return (await ctx.repositories.phonics.findWord(fill(id)))?.audioBytes;
    if (kind === "sound")
      return (await ctx.repositories.phonics.findSound(fill(id)))?.audioBytes;
    if (kind === "syllable")
      return (await ctx.repositories.library.syllables.find(fill(id)))
        ?.audioBytes;
    if (kind === "sentence")
      return (await ctx.repositories.library.sentences.find(fill(id)))
        ?.audioBytes;
    return (await ctx.repositories.phonics.findGrapheme(fill(id)))?.imageBytes;
  };

  then(
    /^the stored size of the (word|sound|grapheme|syllable|sentence) "([^"]*)" should be (none|\d+)$/,
    async (kind: string, id: string, size: string) => {
      expect(await storedSize(kind, id)).toBe(
        size === "none" ? null : Number(size),
      );
    },
  );

  when(
    /^I remember the stored fingerprint of the (word|sound|grapheme|syllable|sentence) "([^"]*)" as "([^"]*)"$/,
    async (kind: string, id: string, name: string) => {
      remembered[name] = (await storedFingerprint(kind, id)) ?? "";
    },
  );

  then(
    /^the stored fingerprint of the (word|sound|grapheme|syllable|sentence) "([^"]*)" should (not )?equal the remembered "([^"]*)"$/,
    async (kind: string, id: string, not: string | undefined, name: string) => {
      const value = (await storedFingerprint(kind, id)) ?? "";
      expect(value).not.toBe("");
      if (not) expect(value).not.toBe(remembered[name]);
      else expect(value).toBe(remembered[name]);
    },
  );

  when(/^the stored object "([^"]*)" disappears$/, async (key: string) => {
    await ctx.repositories.objects.delete(fill(key));
  });

  then(
    /^the response field "([^"]*)" should (be|differ from) the remembered "([^"]*)"$/,
    (path: string, how: string, name: string) => {
      const value = remembered[name];
      if (value === undefined)
        throw new Error(`Nothing remembered as "${name}"`);
      if (how === "be") expect(String(field(path))).toBe(value);
      else expect(String(field(path))).not.toBe(value);
    },
  );

  given(/^media uploads are limited to (\d+) bytes$/, async (limit: string) => {
    ctx = createTestContext({ uploadLimits: { media: Number(limit) } });
    await ctx.ready;
  });

  // Multipart uploads: `@zip`, `@png` and `@text` attach fixture bytes; anything else is a text field.
  const sampleZip = fixtureZip({
    kind: "lang",
    engineSlug: "sample",
    bookSlug: "",
    langCode: "xx",
    version: 1,
  } as ContentItemRecord);
  const attachments: Record<string, { bytes: Buffer; filename: string }> = {
    "@zip": { bytes: Buffer.from(sampleZip), filename: "pack.zip" },
    "@png": { bytes: Buffer.from(solidPng("test")), filename: "icon.png" },
    "@text": {
      bytes: Buffer.from("this is not binary"),
      filename: "notes.txt",
    },
    // Spec 028: ZIPs the pack extraction refuses.
    "@zip-slip": {
      bytes: Buffer.from(
        buildZip([
          { name: "index.html", data: "<p>ok</p>" },
          { name: "../evil.js", placeholder: "__/evil.js", data: "x" },
        ]),
      ),
      filename: "slip.zip",
    },
    "@two-files": {
      bytes: Buffer.from(
        buildZip([
          { name: "a.txt", data: "a" },
          { name: "b.txt", data: "b" },
        ]),
      ),
      filename: "two.zip",
    },
    "@case-clash": {
      bytes: Buffer.from(
        buildZip([
          { name: "Img/A.png", data: "one" },
          { name: "img/a.png", data: "two" },
        ]),
      ),
      filename: "clash.zip",
    },
    // Git Issue #119: an engine ZIP carrying content-schema.json (a closed object schema at 9.0.0).
    "@engine-with-schema": {
      bytes: Buffer.from(
        buildZip([
          { name: "index.html", data: "<p>game</p>" },
          {
            name: "game/content-schema.json",
            data: JSON.stringify({
              "x-schema-version": "9.0.0",
              type: "object",
              additionalProperties: false,
              properties: { title: { type: "string" } },
            }),
          },
        ]),
      ),
      filename: "engine.zip",
    },
    "@override": {
      bytes: Buffer.from(
        zipSync({
          "index.html": strToU8(
            "<html><body>Overridden by the language pack</body></html>",
          ),
        }),
      ),
      filename: "override.zip",
    },
  };
  let uploadedId: string | undefined;

  const upload = async (
    url: string,
    rows: { field: string; value: string }[],
    headers: Record<string, string> = {},
  ): Promise<void> => {
    let req = request(ctx.app).post(url);
    if (identity) req = req.set(MOCK_USER_HEADER, identity);
    if (bearer) req = req.set("Authorization", `Bearer ${bearer}`);
    if (cookie) req = req.set("Cookie", `${SESSION_COOKIE}=${cookie}`);
    for (const [name, value] of Object.entries(headers))
      req = req.set(name, value);
    for (const { field: name, value } of rows) {
      const attachment = attachments[value];
      req = attachment
        ? req.attach(name, attachment.bytes, attachment.filename)
        : req.field(name, value);
    }
    response = await req;
    const item: unknown = (response.body as { item?: { id?: unknown } }).item
      ?.id;
    if (typeof item === "string") uploadedId = item;
  };

  // Spec 028: the public content store next to the uploads store, both recorded.
  const recorded = {
    content: [] as string[],
    uploads: [] as string[],
    contentDeletes: [] as string[],
    seeded: new Set<string>(),
  };
  let recordedStores = false;
  beforeEach(() => {
    recordedStores = false;
    recorded.seeded = new Set();
  });

  let shutdown: AbortController | undefined;
  given("the API is told when the server shuts down", async () => {
    shutdown = new AbortController();
    ctx.dispose();
    ctx = createTestContext({ shutdownSignal: shutdown.signal });
    await ctx.ready;
  });

  when(
    "a language upload is sent and the server starts shutting down while its pack is being extracted",
    async () => {
      const zip = attachments["@zip"];
      if (!zip || !shutdown)
        throw new Error("No @zip fixture or shutdown signal");
      let req = request(ctx.app).post("/api/content-items");
      if (identity) req = req.set(MOCK_USER_HEADER, identity);
      const sent = req
        .field("kind", "lang")
        .field("engineSlug", "ftm")
        .field("langCode", "fr")
        .attach("file", zip.bytes, zip.filename)
        .attach("icon", LANG_ICON, "icon.png");
      const answered = sent.then((r) => r);
      for (let i = 0; i < 200 && contentGate.waiting.length === 0; i += 1)
        await new Promise((resolve) => setTimeout(resolve, 10));
      expect(contentGate.waiting.length).toBeGreaterThan(0);
      shutdown.abort();
      contentGate.open = true;
      for (const resolve of contentGate.waiting.splice(0)) resolve();
      response = await answered;
    },
  );

  given(
    /^the API allows packs of at most (\d+) files?$/,
    async (files: string) => {
      ctx.dispose();
      ctx = createTestContext({ packLimits: { maxFiles: Number(files) } });
      await ctx.ready;
    },
  );

  given(/^the content store holds "(.*)"$/, async (key: string) => {
    await ctx.repositories.contentObjects.putBytes(
      key,
      Buffer.from("ok"),
      "text/plain",
    );
    recorded.seeded.add(key);
  });

  given("the stores record their writes", () => {
    if (recordedStores) return;
    recordedStores = true;
    recorded.content = [];
    recorded.uploads = [];
    recorded.contentDeletes = [];
    const content = ctx.repositories.contentObjects;
    const putBytes = content.putBytes.bind(content);
    const putStream = content.putStream.bind(content);
    const remove = content.delete.bind(content);
    content.putBytes = (key, bytes, type, options) => {
      recorded.content.push(key);
      return putBytes(key, bytes, type, options);
    };
    content.putStream = (key, source, type, options) => {
      recorded.content.push(key);
      return putStream(key, source, type, options);
    };
    content.delete = (key) => {
      recorded.contentDeletes.push(key);
      return remove(key);
    };
    const uploads = ctx.repositories.objects;
    const putFile = uploads.putFile.bind(uploads);
    uploads.putFile = (key, file, type) => {
      recorded.uploads.push(key);
      return putFile(key, file, type);
    };
  });

  given("I forget the recorded writes", () => {
    recorded.content = [];
    recorded.uploads = [];
    recorded.contentDeletes = [];
  });

  given(
    /^the content store fails its (\d+)(?:st|nd|rd|th) write$/,
    (n: string) => {
      const content = ctx.repositories.contentObjects;
      const putBytes = content.putBytes.bind(content);
      const putStream = content.putStream.bind(content);
      let writes = 0;
      const failNth = (source?: { destroy: () => void }): void => {
        writes += 1;
        if (writes === Number(n)) {
          source?.destroy();
          throw new Error("storage unavailable");
        }
      };
      content.putBytes = async (key, bytes, type, options) => {
        failNth();
        return putBytes(key, bytes, type, options);
      };
      content.putStream = async (key, source, type, options) => {
        failNth(source);
        return putStream(key, source, type, options);
      };
    },
  );

  given("the uploads store fails to store ZIPs", () => {
    const uploads = ctx.repositories.objects;
    const putFile = uploads.putFile.bind(uploads);
    uploads.putFile = async (key, file, type) => {
      if (key.endsWith(".zip")) throw new Error("disk full");
      return putFile(key, file, type);
    };
  });

  const uploadedRow = async (): Promise<ContentItemRecord> => {
    const row =
      uploadedId === undefined
        ? undefined
        : await ctx.repositories.contentItems.findById(uploadedId);
    if (!row) throw new Error("No uploaded item");
    return row;
  };

  const uploadedManifest = async (): Promise<PackManifest> => {
    const id = (await uploadedRow()).id;
    const object = await ctx.repositories.contentObjects.get(
      `static/packs/${id}/manifest.json`,
    );
    if (!object) throw new Error(`No pack manifest for ${id}`);
    return JSON.parse(
      Buffer.from(object.bytes).toString("utf8"),
    ) as PackManifest;
  };

  then(
    "the uploaded item's pack manifest should be valid and every listed file stored",
    async () => {
      const manifest = await uploadedManifest();
      expect(createV2Validator().packManifest(manifest)).toMatchObject({
        valid: true,
      });
      expect(manifest.itemId).toBe(uploadedId);
      for (const file of manifest.files) {
        const object = await ctx.repositories.contentObjects.get(
          `static/packs/${manifest.itemId}/files/${file.path}`,
        );
        expect(object?.bytes.byteLength).toBe(file.size);
        expect(
          createHash("sha256")
            .update(object?.bytes ?? new Uint8Array())
            .digest("hex"),
        ).toBe(file.sha256);
      }
    },
  );

  then(
    /^the content store should hold the uploaded item's icon as "(@\w+)" typed "(.*)" with Cache-Control "(.*)"$/,
    async (attachment: string, type: string, cacheControl: string) => {
      const object = await ctx.repositories.contentObjects.get(
        `static/icons/${(await uploadedRow()).id}.png`,
      );
      expect(
        object &&
          Buffer.compare(
            Buffer.from(object.bytes),
            attachments[attachment]?.bytes ?? Buffer.alloc(0),
          ),
      ).toBe(0);
      expect(object).toMatchObject({ contentType: type, cacheControl });
    },
  );

  then("the content store should hold no ZIP", () => {
    expect(recorded.content.length).toBeGreaterThan(0);
    expect(
      recorded.content.filter(
        (key) => key.endsWith(".zip") || key.startsWith("zips/"),
      ),
    ).toEqual([]);
  });

  then(
    "the uploads store should still hold the uploaded item's ZIP and icon",
    async () => {
      const row = await uploadedRow();
      expect(await ctx.repositories.objects.exists(row.storageKey)).toBe(true);
      expect(
        row.iconStorageKey &&
          (await ctx.repositories.objects.exists(row.iconStorageKey)),
      ).toBe(true);
    },
  );

  then(
    /^the uploaded item should record its pack(?: and the icon "(@\w+)"| and no icon)$/,
    async (attachment: string | undefined) => {
      const row = await uploadedRow();
      const manifest = await uploadedManifest();
      expect(row.packBytes).toBe(manifest.totalBytes);
      expect(row.packFileCount).toBe(manifest.files.length);
      const icon =
        attachment === undefined ? undefined : attachments[attachment]?.bytes;
      expect(row.iconBytes).toBe(icon ? icon.byteLength : null);
      expect(row.iconSha256).toBe(
        icon ? createHash("sha256").update(icon).digest("hex") : null,
      );
    },
  );

  then("both stores should hold only what they held before", async () => {
    for (const key of recorded.seeded)
      expect(await ctx.repositories.contentObjects.exists(key)).toBe(true);
    for (const key of recorded.content.filter((k) => !recorded.seeded.has(k))) {
      expect(await ctx.repositories.contentObjects.exists(key)).toBe(false);
    }
    for (const key of recorded.uploads)
      expect(await ctx.repositories.objects.exists(key)).toBe(false);
  });

  then(
    "the first content delete should be the pack manifest, and every content write deleted",
    () => {
      expect(recorded.contentDeletes[0]).toMatch(
        /^static\/packs\/[^/]+\/manifest\.json$/,
      );
      expect([...new Set(recorded.contentDeletes)].sort()).toEqual(
        [...new Set(recorded.content)].sort(),
      );
    },
  );

  const contentGate = { open: true, waiting: [] as (() => void)[] };
  let concurrentUploads: Promise<Response>[] = [];
  /** The server behind a request the client aborted (supertest only closes its own server on a response). */
  let abortedServer: ReturnType<typeof createServer> | undefined;
  const closeAbortedServer = async (): Promise<void> => {
    const server = abortedServer;
    abortedServer = undefined;
    if (!server) return;
    server.closeAllConnections();
    await new Promise((resolve) => server.close(resolve));
  };
  beforeEach(() => {
    contentGate.open = true;
    contentGate.waiting = [];
    concurrentUploads = [];
  });
  afterEach(async () => {
    // A scenario that failed while writes were held must not leave its requests hanging.
    contentGate.open = true;
    for (const resolve of contentGate.waiting.splice(0)) resolve();
    await Promise.allSettled(concurrentUploads);
    await closeAbortedServer();
  });

  given("content store writes wait until released", () => {
    contentGate.open = false;
    const content = ctx.repositories.contentObjects;
    const putBytes = content.putBytes.bind(content);
    const putStream = content.putStream.bind(content);
    const wait = (): Promise<void> =>
      contentGate.open
        ? Promise.resolve()
        : new Promise((resolve) => contentGate.waiting.push(resolve));
    content.putBytes = async (key, bytes, type, options) => {
      await wait();
      return putBytes(key, bytes, type, options);
    };
    content.putStream = async (key, source, type, options) => {
      await wait();
      return putStream(key, source, type, options);
    };
  });

  when(
    "a language upload is sent and the client disconnects while its pack is being extracted",
    async () => {
      const zip = attachments["@zip"];
      if (!zip) throw new Error("No @zip fixture");
      abortedServer = createServer(ctx.app);
      await new Promise<void>((resolve) =>
        abortedServer?.listen(0, "127.0.0.1", resolve),
      );
      let req = request(abortedServer).post("/api/content-items");
      if (identity) req = req.set(MOCK_USER_HEADER, identity);
      const sent = req
        .field("kind", "lang")
        .field("engineSlug", "ftm")
        .field("langCode", "fr")
        .attach("file", zip.bytes, zip.filename)
        .attach("icon", LANG_ICON, "icon.png");
      void sent.then(
        () => undefined,
        () => undefined,
      );
      for (let i = 0; i < 200 && contentGate.waiting.length === 0; i += 1)
        await new Promise((resolve) => setTimeout(resolve, 10));
      expect(contentGate.waiting.length).toBeGreaterThan(0);
      sent.abort();
      await new Promise((resolve) => setTimeout(resolve, 20));
      contentGate.open = true;
      for (const resolve of contentGate.waiting.splice(0)) resolve();
    },
  );

  then(
    /^there should eventually be (\d+) "(.*)" "(.*)" language packs$/,
    async (count: string, engine: string, lang: string) => {
      let found = 0;
      for (let i = 0; i < 200; i += 1) {
        found = (
          await ctx.repositories.contentItems.findAll({
            kind: "lang",
            engineSlug: engine,
            langCode: lang,
          })
        ).length;
        if (found === Number(count)) break;
        await new Promise((resolve) => setTimeout(resolve, 10));
      }
      expect(found).toBe(Number(count));
      await closeAbortedServer();
    },
  );

  when("three language uploads are sent at once", async () => {
    const zip = attachments["@zip"];
    if (!zip) throw new Error("No @zip fixture");
    concurrentUploads = [1, 2, 3].map(() => {
      let req = request(ctx.app).post("/api/content-items");
      if (identity) req = req.set(MOCK_USER_HEADER, identity);
      return req
        .field("kind", "lang")
        .field("engineSlug", "ftm")
        .field("langCode", "fr")
        .attach("file", zip.bytes, zip.filename)
        .attach("icon", LANG_ICON, "icon.png")
        .then((r) => r);
    });
    for (let i = 0; i < 300 && contentGate.waiting.length < 2; i += 1)
      await new Promise((resolve) => setTimeout(resolve, 10));
    // Give a third extraction the time it would need to start, were it allowed to.
    await new Promise((resolve) => setTimeout(resolve, 200));
  });

  then(
    /^only (\d+) uploads should have started writing to the content store$/,
    (count: string) => {
      const items = new Set(
        recorded.content.map(
          (key) => /^static\/packs\/([^/]+)\//.exec(key)?.[1],
        ),
      );
      expect(items.size).toBe(Number(count));
    },
  );

  when("the content store writes are released", () => {
    contentGate.open = true;
    for (const resolve of contentGate.waiting.splice(0)) resolve();
  });

  then(/^all three uploads should answer (\d+)$/, async (status: string) => {
    const answers = await Promise.all(concurrentUploads);
    expect(answers.map((r) => r.status)).toEqual([
      Number(status),
      Number(status),
      Number(status),
    ]);
  });

  then("the response item should not show the pack statistics", () => {
    const item = (last().body as { item: Record<string, unknown> }).item;
    for (const name of [
      "packBytes",
      "packFileCount",
      "iconBytes",
      "iconSha256",
    ])
      expect(Object.keys(item)).not.toContain(name);
  });

  then("no store should have been written", () => {
    expect(recorded.content).toEqual([]);
    expect(recorded.uploads).toEqual([]);
  });

  then(
    /^the error message should be like "(.*)" and name no key or id$/,
    (pattern: string) => {
      const message = (last().body as ErrorBody).error.message;
      expect(message).toMatch(new RegExp(pattern));
      expect(message).not.toMatch(/static\/|zips\/|[0-9a-f]{8}-[0-9a-f]{4}-/);
    },
  );

  // Git Issue #149: a feature file cannot hold U+0000, so the step adds the named field holding one ("e", NUL, "n").
  when(
    /^I upload to "([^"]*)" with the field "([^"]*)" holding a NUL and:$/,
    async (
      url: string,
      name: string,
      rows: { field: string; value: string }[],
    ) => {
      await upload(url, [...rows, { field: name, value: "e\u0000n" }]);
    },
  );

  when(
    /^I upload to "([^"]*)" with:$/,
    async (url: string, rows: { field: string; value: string }[]) => {
      await upload(url, rows);
    },
  );

  when(
    /^I upload to "([^"]*)" with the idempotency key "([^"]*)":$/,
    async (
      url: string,
      key: string,
      rows: { field: string; value: string }[],
    ) => {
      await upload(url, rows, { "Idempotency-Key": key });
    },
  );

  given(
    /^the contributor has an upload with the idempotency key "(.*)" in progress$/,
    async (key: string) => {
      // Claims are scoped per uploader (email + NUL + key), as UploadService.begin does.
      const scoped = `${MOCK_USERS.contributor}\u0000${key}`;
      expect(
        (
          await ctx.repositories.uploadClaims.claim(
            scoped,
            "another-request",
            new Date(),
          )
        ).status,
      ).toBe("claimed");
    },
  );

  // Previews are capability URLs: these steps deliberately send no credentials.
  let previewToken: string | undefined;

  const createPreview = async (id: string): Promise<void> => {
    await send("POST", `/api/content-items/${id}/previews`);
    expect(last().status).toBe(201);
    previewToken = (last().body as { token: string }).token;
  };

  const anonymousGet = async (url: string): Promise<void> => {
    response = await request(ctx.app).get(fill(url));
    expectNoUnresolvedReference("GET", fill(url));
  };

  const previewBase = (): string => {
    if (!previewToken) throw new Error("No preview was created");
    return `/api/previews/${previewToken}`;
  };

  given(/^I created a preview of content item "(.*)"$/, async (id: string) => {
    await createPreview(id);
  });

  given("I created a preview of the uploaded item", async () => {
    if (!uploadedId) throw new Error("Nothing was uploaded");
    await createPreview(uploadedId);
  });

  when("I GET the preview entry without credentials", async () => {
    await anonymousGet(`${previewBase()}/`);
  });

  when(
    "I GET the preview entry with an upper-case path without credentials",
    async () => {
      await anonymousGet(
        `${previewBase()
          .toUpperCase()
          .replace(previewToken?.toUpperCase() ?? "", previewToken ?? "")}/`,
      );
    },
  );

  when(
    "I GET the preview entry with a percent-encoded token without credentials",
    async () => {
      // Tokens are base64url (ASCII), so encoding each byte is exact.
      const encoded = Array.from(
        Buffer.from(previewToken ?? "", "ascii"),
        (byte) => `%${byte.toString(16).toUpperCase().padStart(2, "0")}`,
      ).join("");
      await anonymousGet(`/api/previews/${encoded}/`);
    },
  );

  when("I GET the preview without its trailing slash", async () => {
    await anonymousGet(previewBase());
  });

  when(
    /^I GET the preview file "(.*)" without credentials$/,
    async (file: string) => {
      await anonymousGet(`${previewBase()}/${file}`);
    },
  );

  when(
    /^I GET "(.*)" of the preview without credentials$/,
    async (file: string) => {
      await anonymousGet(`${previewBase()}/${file}`);
    },
  );

  when(
    /^I GET "(.*)" with "(.*)" encoded (\d+) levels? deep without credentials$/,
    async (template: string, inner: string, levels: string) => {
      await anonymousGet(encodedPath(template, inner, Number(levels)));
    },
  );

  when(
    /^I GET the preview path "(.*)" without credentials$/,
    async (template: string) => {
      if (!previewToken) throw new Error("No preview was created");
      await anonymousGet(template.replace("{token}", previewToken));
    },
  );

  when(/^I GET "(.*)" without credentials$/, async (url: string) => {
    await anonymousGet(url);
  });

  then("the response body should be, with a final newline:", (text: string) => {
    // Git Issue #43: a downloaded file, byte for byte (the docstring has no final newline of its own).
    expect(last().text).toBe(`${text}\n`);
  });

  then(
    /^the response body should (not )?contain "(.*)"$/,
    (not: string | undefined, text: string) => {
      const expected = text.replace(/\\"/g, '"');
      if (not) expect(last().text).not.toContain(expected);
      else expect(last().text).toContain(expected);
    },
  );

  then("the console bridge should come before the game's own scripts", () => {
    const html = last().text;
    const bridge = html.indexOf("cr-preview-log");
    const game = html.indexOf('src="./game.js"');
    expect(bridge).toBeGreaterThan(-1);
    expect(game).toBeGreaterThan(bridge);
  });

  then(
    /^the response header "(.*)" should not contain "(.*)"$/,
    (name: string, text: string) => {
      expect(String(last().headers[name.toLowerCase()])).not.toContain(text);
    },
  );

  let parallelResults: Response[] = [];

  when(
    /^I upload a language pack for "(.*)" "(.*)" (\d+) times at the same time$/,
    async (engine: string, lang: string, times: string) => {
      const one = () => {
        let req = request(ctx.app).post("/api/content-items");
        if (identity) req = req.set(MOCK_USER_HEADER, identity);
        const zip = attachments["@zip"];
        if (!zip) throw new Error("No @zip fixture");
        return req
          .field("kind", "lang")
          .field("engineSlug", engine)
          .field("langCode", lang)
          .attach("file", zip.bytes, zip.filename)
          .attach("icon", LANG_ICON, "icon.png");
      };
      parallelResults = await Promise.all(
        Array.from({ length: Number(times) }, one),
      );
    },
  );

  then(
    /^the parallel uploads should all succeed with versions "(.*)"$/,
    (list: string) => {
      expect(parallelResults.map((r) => r.status)).toEqual(
        parallelResults.map(() => 201),
      );
      const versions = parallelResults
        .map((r) => (r.body as { item: { version: number } }).item.version)
        .sort((a, b) => a - b);
      expect(versions.join(", ")).toBe(list);
    },
  );

  given(/^releasing an idempotency claim takes (\d+) ms$/, (ms: string) => {
    const claims = ctx.repositories.uploadClaims;
    const release = claims.release.bind(claims);
    claims.release = async (key, owner) => {
      await new Promise((done) => setTimeout(done, Number(ms)));
      await release(key, owner);
    };
  });

  // A deterministic race: the first upload is held inside its file write until the scenario lets it go.
  let firstUpload: Promise<Response> | undefined;
  let letFirstFinish: (() => void) | undefined;
  let firstResponse: Response | undefined;

  const raceUpload = (key: string): Test => {
    let req = request(ctx.app)
      .post("/api/content-items")
      .set("Idempotency-Key", key);
    if (identity) req = req.set(MOCK_USER_HEADER, identity);
    const zip = attachments["@zip"];
    if (!zip) throw new Error("No @zip fixture");
    return req
      .field("kind", "lang")
      .field("engineSlug", "ftm")
      .field("langCode", "fr")
      .attach("file", zip.bytes, zip.filename)
      .attach("icon", LANG_ICON, "icon.png");
  };

  when(
    /^a first upload with the idempotency key "(.*)" is still storing its file$/,
    async (key: string) => {
      const objects = ctx.repositories.objects;
      const putFile = objects.putFile.bind(objects);
      let entered: () => void = () => undefined;
      const reachedWrite = new Promise<void>((done) => {
        entered = done;
      });
      const gate = new Promise<void>((done) => {
        letFirstFinish = done;
      });
      objects.putFile = async (k, file, type) => {
        entered();
        await gate;
        return putFile(k, file, type);
      };
      firstUpload = raceUpload(key).then((r) => r);
      await reachedWrite;
    },
  );

  when(
    /^a (?:second|third) identical upload with the key "(.*)" arrives$/,
    async (key: string) => {
      response = await raceUpload(key);
    },
  );

  then(
    "the second upload should be refused with 409 and a Retry-After header",
    () => {
      expect(last().status).toBe(409);
      expect(last().headers["retry-after"]).toBe("5");
    },
  );

  when("the first upload finishes", async () => {
    letFirstFinish?.();
    firstResponse = await firstUpload;
  });

  then(/^the first upload should have answered (\d+)$/, (status: string) => {
    expect(firstResponse?.status).toBe(Number(status));
  });

  then(/^it should replay the first upload with (\d+)$/, (status: string) => {
    expect(last().status).toBe(Number(status));
    expect((last().body as { deduped: boolean }).deduped).toBe(true);
    expect((last().body as { item: { id: string } }).item.id).toBe(
      (firstResponse?.body as { item: { id: string } }).item.id,
    );
  });

  when("I GET the icon of the uploaded item", async () => {
    if (!uploadedId) throw new Error("Nothing was uploaded");
    await send("GET", `/api/content-items/${uploadedId}/icon`);
  });

  given(/^uploads are limited to (\d+) bytes$/, async (limit: string) => {
    ctx = createTestContext({
      uploadLimits: { file: Number(limit), icon: Number(limit) },
    });
    await ctx.ready;
  });

  when(
    /^I GET "([^"]*)" from origin "([^"]*)"$/,
    async (url: string, origin: string) => {
      await send("GET", url, undefined, origin);
    },
  );

  when(
    /^I send a preflight request for (\w+) "([^"]*)" from origin "([^"]*)"$/,
    async (method: string, url: string, origin: string) => {
      response = await request(ctx.app)
        .options(url)
        .set("Origin", origin)
        .set("Access-Control-Request-Method", method);
    },
  );

  when(/^I (GET|DELETE) the returned location$/, async (method: string) => {
    const location = last().headers["location"];
    if (typeof location !== "string")
      throw new Error("The last response had no Location header");
    await send(method, location);
  });

  // Assertions ----------------------------------------------------------------

  then(/^the response status should be (\d+)$/, (status: string) => {
    expect({
      status: last().status,
      body: last().body as unknown,
    }).toMatchObject({ status: Number(status) });
  });

  then(/^the error code should be "(.*)"$/, (code: string) => {
    expect((last().body as ErrorBody).error.code).toBe(code);
  });

  then(/^the error message should mention "(.*)"$/, (text: string) => {
    expect((last().body as ErrorBody).error.message).toContain(text);
  });

  then("the response should be exactly:", (json: string) => {
    expect(last().body).toEqual(JSON.parse(json) as unknown);
  });

  then("the response should match:", (json: string) => {
    expect(last().body).toMatchObject(JSON.parse(json) as object);
  });

  then(
    /^the response field "(.*)" should match:$/,
    (path: string, json: string) => {
      expect(field(path)).toMatchObject(JSON.parse(json) as object);
    },
  );

  then(/^the response should be a list of (\d+) items?$/, (count: string) => {
    expect(list()).toHaveLength(Number(count));
  });

  then("the response list should contain an item matching:", (json: string) => {
    expect(list()).toContainEqual(
      expect.objectContaining(JSON.parse(json) as object),
    );
  });

  then(
    "the response list should not contain an item matching:",
    (json: string) => {
      expect(list()).not.toContainEqual(
        expect.objectContaining(JSON.parse(json) as object),
      );
    },
  );

  then(
    /^every item in the response list should have "(.*)" equal to (.+)$/,
    (key: string, json: string) => {
      const expected: unknown = JSON.parse(json);
      for (const item of list())
        expect((item as Record<string, unknown>)[key]).toEqual(expected);
    },
  );

  then(
    /^the response field "(.*)" should match "(.*)"$/,
    (path: string, pattern: string) => {
      expect(String(field(path))).toMatch(new RegExp(pattern));
    },
  );

  then(
    /^the response field "(.*)" should equal (.+)$/,
    (path: string, json: string) => {
      expect(field(path)).toEqual(JSON.parse(fill(json)));
    },
  );

  then(
    /^the response list "(.*)" should have no "(.*)" equal to (.+)$/,
    (path: string, key: string, json: string) => {
      const items = field(path);
      if (!Array.isArray(items) || items.length === 0)
        throw new Error(`Expected a non-empty list at ${path}`);
      const unexpected: unknown = JSON.parse(json);
      for (const item of items)
        expect((item as Record<string, unknown>)[key]).not.toEqual(unexpected);
    },
  );

  const tiles = (path: string): string[] => {
    const entries = field(path);
    if (!Array.isArray(entries)) throw new Error(`Expected a list at ${path}`);
    return entries.map((entry) => {
      const { engineSlug, bookSlug, langCode } = entry as Record<
        string,
        unknown
      >;
      return [engineSlug, bookSlug ?? "", langCode].map(String).join("/");
    });
  };

  then(
    /^the response field "(.*)" should (not )?contain a tile "(.*)" "(.*)" "(.*)"$/,
    (
      path: string,
      not: string | undefined,
      engine: string,
      book: string,
      lang: string,
    ) => {
      const tile = `${engine}/${book}/${lang}`;
      if (not) expect(tiles(path)).not.toContain(tile);
      else expect(tiles(path)).toContain(tile);
    },
  );

  then(
    /^the response field "(.*)" should be a list of (\d+) items?$/,
    (path: string, count: string) => {
      expect(field(path)).toHaveLength(Number(count));
    },
  );

  then(
    /^the response header "(.*)" should match "(.*)"$/,
    (name: string, pattern: string) => {
      expect(String(last().headers[name.toLowerCase()])).toMatch(
        new RegExp(pattern),
      );
    },
  );

  then(
    /^the response header "(.*)" should be "(.*)"$/,
    (name: string, value: string) => {
      expect(last().headers[name.toLowerCase()]).toBe(value);
    },
  );

  then(
    /^the response header "([^"]*)" should contain "([^"]*)"$/,
    (name: string, text: string) => {
      expect(last().headers[name.toLowerCase()] ?? "").toContain(text);
    },
  );

  then(/^the response header "(.*)" should be absent$/, (name: string) => {
    expect(last().headers[name.toLowerCase()]).toBeUndefined();
  });

  then(
    "the session cookie should be set as httpOnly, SameSite=Lax and path-wide",
    () => {
      const set = sessionSetCookie() ?? "";
      expect(set).toMatch(/; HttpOnly/i);
      expect(set).toMatch(/; SameSite=Lax/i);
      expect(set).toMatch(/; Path=\/(;|$)/i);
      expect(cookie).not.toBeNull();
    },
  );

  then("the session cookie should be cleared", () => {
    expect(sessionSetCookie()).toMatch(new RegExp(`^${SESSION_COOKIE}=;`));
    expect(cookie).toBeNull();
  });

  // Session expiry (spec 070): the stored end is moved directly, so the scenarios need no clock.
  const FOURTEEN_DAYS_MS = 14 * 86_400_000;
  const storedSessionId = (): string => {
    if (!cookie) throw new Error("No session cookie");
    return cookie;
  };

  given(
    /^my session was last renewed (\d+) hours? ago$/,
    async (hours: string) => {
      await ctx.repositories.sessions.setExpiresAt(
        storedSessionId(),
        new Date(Date.now() + FOURTEEN_DAYS_MS - Number(hours) * 3_600_000),
      );
    },
  );

  given(/^my session ended (\d+) minutes? ago$/, async (minutes: string) => {
    await ctx.repositories.sessions.setExpiresAt(
      storedSessionId(),
      new Date(Date.now() - Number(minutes) * 60_000),
    );
  });

  then("the session cookie should last 14 days", () => {
    expect(sessionSetCookie()).toMatch(/; Max-Age=1209600(;|$)/i);
  });

  then("my stored session should end 14 days from now", async () => {
    const end =
      (
        await ctx.repositories.sessions.findById(storedSessionId())
      )?.expiresAt?.getTime() ?? 0;
    expect(Math.abs(end - (Date.now() + FOURTEEN_DAYS_MS))).toBeLessThan(
      60_000,
    );
  });

  then("my stored session should be gone", async () => {
    expect(
      await ctx.repositories.sessions.findById(storedSessionId()),
    ).toBeUndefined();
  });

  then("no session cookie should be set", () => {
    expect(sessionSetCookie()).toBeUndefined();
  });

  then("the response body should not contain the session id", () => {
    expect(cookie).not.toBeNull();
    expect(last().text).not.toContain(cookie ?? "");
  });

  then(
    /^the repository file "(.*)" should contain the line "(.*)"$/,
    (file: string, line: string) => {
      const text = readFileSync(path.resolve(__dirname, "../..", file), "utf8");
      expect(text.split("\n").map((l) => l.trimEnd())).toContain(line);
    },
  );

  // Logs ----------------------------------------------------------------------

  interface LogLine {
    level: string;
    msg: string;
    reqId?: string;
    method?: string;
    path?: string;
    status?: number;
    ms?: unknown;
    user?: string | null;
    credential?: string | null;
    err?: { message?: string };
  }
  const logLines = (): LogLine[] =>
    ctx.logs.map((line) => JSON.parse(line) as LogLine);
  const requestLines = (): LogLine[] =>
    logLines().filter((line) => line.msg === "request completed");
  let lastLog: LogLine | undefined;
  const secrets: string[] = [];

  when(
    /^I GET "([^"]*)" with the request id "(.*)"$/,
    async (url: string, id: string) => {
      await send("GET", url, undefined, undefined, cookie, {
        "X-Request-Id": id,
      });
    },
  );

  then(
    /^exactly one request log line should be captured for "(\w+) (.*)" with status (\d+)$/,
    (method: string, url: string, status: string) => {
      const matches = requestLines().filter(
        (line) =>
          line.method === method &&
          line.path === url &&
          line.status === Number(status),
      );
      expect(matches).toHaveLength(1);
      lastLog = matches[0];
    },
  );

  then(
    /^that log line should have the user "(.*)" over a "(.*)"$/,
    (user: string, credential: string) => {
      expect(lastLog).toMatchObject({ user, credential });
    },
  );

  then("that log line should have a numeric duration and a request id", () => {
    expect(typeof lastLog?.ms).toBe("number");
    expect(lastLog?.reqId).toMatch(/^[0-9a-f-]{36}$/);
  });

  then(
    /^the request log line should have the request id "(.*)"$/,
    (id: string) => {
      expect(requestLines().map((line) => line.reqId)).toContain(id);
    },
  );

  then(/^no captured log line should contain "(.*)"$/, (text: string) => {
    expect(ctx.logs.filter((line) => line.includes(text))).toEqual([]);
  });

  then("no error-level log line should be captured", () => {
    expect(logLines().filter((line) => line.level === "error")).toEqual([]);
  });

  then("no request log line should be captured", () => {
    expect(requestLines()).toEqual([]);
  });

  then(
    /^an "(.*)" log line should be captured with the request id "(.*)" and the error "(.*)"$/,
    (level: string, id: string, message: string) => {
      expect(logLines()).toContainEqual(
        expect.objectContaining({
          level,
          reqId: id,
          err: expect.objectContaining({ message }) as unknown,
        }),
      );
    },
  );

  given(
    /^I remember the response field "(.*)" as a secret$/,
    (name: string) => {
      const value: unknown = (last().body as Record<string, unknown>)[name];
      if (typeof value !== "string" || value.length < 20)
        throw new Error(`No secret in field ${name}`);
      secrets.push(value);
    },
  );

  given(
    /^I use the remembered secret (\d+) as a bearer token$/,
    (index: string) => {
      identity = null;
      bearer = secrets[Number(index) - 1] ?? null;
    },
  );

  const piecesOf = (secret: string, size: number): string[] =>
    Array.from({ length: Math.max(0, secret.length - size + 1) }, (_, start) =>
      secret.slice(start, start + size),
    );

  const expectNoPiece = (secret: string, size: number): void => {
    expect(secret.length).toBeGreaterThanOrEqual(size);
    expect(ctx.logs.length).toBeGreaterThan(0);
    // A token that is only percent-encoded in a log line still leaks, so lines are fully decoded first.
    const readable = ctx.logs.flatMap((line) => [line, decodeEverything(line)]);
    const leaks = piecesOf(secret, size).filter((piece) =>
      readable.some((line) => line.includes(piece)),
    );
    expect(leaks).toEqual([]);
  };

  then(
    /^no captured log line should contain any (\d+)-character piece of a remembered secret$/,
    (size: string) => {
      expect(secrets.length).toBeGreaterThan(0);
      for (const secret of secrets) expectNoPiece(secret, Number(size));
    },
  );

  then(
    /^no captured log line should contain any (\d+)-character piece of "(.*)"$/,
    (size: string, secret: string) => {
      expectNoPiece(secret, Number(size));
    },
  );

  then(
    /^a "(.*)" log line "(.*)" should have exactly the fields (.*)$/,
    (level: string, msg: string, fields: string) => {
      const lines = logLines().filter(
        (line) => line.level === level && line.msg === msg,
      );
      expect(lines.length).toBeGreaterThan(0);
      const expected = JSON.parse(fields) as Record<string, unknown>;
      for (const line of lines) {
        const {
          time: _time,
          level: _level,
          msg: _msg,
          reqId: _reqId,
          ...rest
        } = line as LogLine & { time?: unknown };
        expect(rest).toEqual(expected);
      }
    },
  );

  then("no captured log line should contain a remembered secret", () => {
    expect(secrets.length).toBeGreaterThan(0);
    for (const secret of secrets)
      expect(ctx.logs.filter((line) => line.includes(secret))).toEqual([]);
  });

  given(/^the engines store fails with "(.*)"$/, (message: string) => {
    ctx.repositories.engines.findAll = () => Promise.reject(new Error(message));
  });

  given(/^the object store fails with "(.*)"$/, (message: string) => {
    ctx.repositories.objects.exists = () => Promise.reject(new Error(message));
  });

  // Postgres mode adds a `database` readiness check (spec 008); here it is a stand-in that answers or fails.
  given("the server checks a database that answers", async () => {
    ctx = createTestContext({
      readinessChecks: { database: () => Promise.resolve() },
    });
    await ctx.ready;
  });

  given(
    /^the server checks a database that fails with "(.*)"$/,
    async (message: string) => {
      ctx = createTestContext({
        readinessChecks: { database: () => Promise.reject(new Error(message)) },
      });
      await ctx.ready;
    },
  );

  // Rate limits: low limits and a controllable clock.
  let clockMs = 0;

  given(
    /^the rate limits are (\d+) requests and (\d+) sign-ins per minute$/,
    async (max: string, authMax: string) => {
      clockMs = 0;
      ctx = createTestContext({
        rateLimits: {
          enabled: true,
          max: Number(max),
          authMax: Number(authMax),
          now: () => clockMs,
        },
      });
      await ctx.ready;
    },
  );

  given("rate limiting is disabled", async () => {
    ctx = createTestContext({
      rateLimits: { enabled: false, max: 1, authMax: 1 },
    });
    await ctx.ready;
  });

  when("a minute passes", () => {
    clockMs += 60_000;
  });

  when(/^I GET "([^"]*)" (\d+) times$/, async (url: string, times: string) => {
    for (let i = 0; i < Number(times); i += 1) await send("GET", url);
  });

  when(
    /^I GET the preview entry without credentials (\d+) times$/,
    async (times: string) => {
      for (let i = 0; i < Number(times); i += 1)
        await anonymousGet(`${previewBase()}/`);
    },
  );

  when(
    /^I GET "([^"]*)" with the header "(.*)" set to "(.*)"$/,
    async (url: string, name: string, value: string) => {
      await send("GET", url, undefined, undefined, cookie, { [name]: value });
    },
  );

  // Interrupted uploads: a real socket that disconnects mid-body.
  let scratchTemp: string | undefined;
  let sawTempFile = false;
  let storedKeys: string[] = [];

  afterEach(() => {
    if (scratchTemp) rmSync(scratchTemp, { recursive: true, force: true });
    scratchTemp = undefined;
    sawTempFile = false;
    storedKeys = [];
  });

  /** Every file under `dir`, recursively (the parser streams into a per-request sub-folder). */
  const filesUnder = (dir: string): string[] =>
    readdirSync(dir, { withFileTypes: true }).flatMap((entry) =>
      entry.isDirectory()
        ? filesUnder(path.join(dir, entry.name))
        : [path.join(dir, entry.name)],
    );

  const useScratchUploads = async (limits: {
    file?: number;
    icon?: number;
  }): Promise<void> => {
    scratchTemp = mkdtempSync(path.join(tmpdir(), "cl-abort-"));
    ctx = createTestContext({
      uploadLimits: { ...limits, tempRoot: scratchTemp },
    });
    await ctx.ready;
    // Record every write to the object store, so "stores nothing" can be asserted.
    const objects = ctx.repositories.objects;
    const putFile = objects.putFile.bind(objects);
    const putBytes = objects.putBytes.bind(objects);
    objects.putFile = (key, file, type) => {
      storedKeys.push(key);
      return putFile(key, file, type);
    };
    objects.putBytes = (key, bytes, type) => {
      storedKeys.push(key);
      return putBytes(key, bytes, type);
    };
  };

  given("uploads stream to a scratch temporary directory", async () => {
    await useScratchUploads({});
  });

  given(
    /^uploads are limited to (\d+) bytes and stream to a scratch temporary directory$/,
    async (limit: string) => {
      await useScratchUploads({ file: Number(limit), icon: Number(limit) });
    },
  );

  then("no file should have been stored", () => {
    expect(storedKeys).toEqual([]);
  });

  then(
    "a temporary upload file should have existed before the disconnect",
    () => {
      expect(sawTempFile).toBe(true);
    },
  );

  when(
    /^I start an upload with the idempotency key "(.*)" and disconnect midway$/,
    async (key: string) => {
      const server = createServer(ctx.app);
      await new Promise<void>((done) => server.listen(0, "127.0.0.1", done));
      const address = server.address();
      if (address === null || typeof address === "string")
        throw new Error("No port");
      const boundary = "xxBOUNDARYxx";
      const part = (name: string, value: string): string =>
        `--${boundary}\r\nContent-Disposition: form-data; name="${name}"\r\n\r\n${value}\r\n`;
      const head = [
        "POST /api/content-items HTTP/1.1",
        `Host: 127.0.0.1:${String(address.port)}`,
        `Content-Type: multipart/form-data; boundary=${boundary}`,
        "Content-Length: 1000000",
        `Idempotency-Key: ${key}`,
        ...(identity ? [`${MOCK_USER_HEADER}: ${identity}`] : []),
        "",
        "",
      ].join("\r\n");
      const body =
        part("kind", "lang") +
        part("engineSlug", "ftm") +
        part("langCode", "fr") +
        `--${boundary}\r\nContent-Disposition: form-data; name="file"; filename="pack.zip"\r\nContent-Type: application/zip\r\n\r\n`;
      const socket = connect(address.port, "127.0.0.1");
      await new Promise<void>((done) => socket.once("connect", done));
      socket.write(head + body);
      socket.write(Buffer.alloc(4096, 1));
      // Wait until the server is streaming the file to disk (proves there was something to clean up), then drop.
      const dir = scratchTemp;
      if (!dir) throw new Error("No scratch directory");
      const deadline = Date.now() + 2000;
      while (filesUnder(dir).length === 0 && Date.now() < deadline)
        await new Promise((done) => setTimeout(done, 10));
      sawTempFile = filesUnder(dir).length > 0;
      socket.destroy();
      await new Promise((done) => setTimeout(done, 50));
      await new Promise<void>((done) =>
        server.close(() => {
          done();
        }),
      );
    },
  );

  then("the scratch temporary directory should become empty", async () => {
    if (!scratchTemp) throw new Error("No scratch directory");
    const dir = scratchTemp;
    const deadline = Date.now() + 2000;
    while (readdirSync(dir).length > 0 && Date.now() < deadline)
      await new Promise((done) => setTimeout(done, 25));
    expect(readdirSync(dir)).toEqual([]);
    // Let the route's catch block release the Idempotency-Key claim.
    await new Promise((done) => setTimeout(done, 50));
  });

  given("the server is draining", () => {
    ctx.drain();
  });

  given(/^the log level is "(.*)"$/, async (level: string) => {
    const known = LOG_LEVELS.find((l) => l === level);
    if (!known) throw new Error(`Unknown log level ${level}`);
    ctx = createTestContext({ logLevel: known });
    await ctx.ready;
  });

  then("the response body should be empty", () => {
    expect(last().text).toBe("");
  });

  // Apps (spec 010) ---------------------------------------------------------------------------------------------------

  when(
    /^I PATCH "([^"]*)" with the FTM schema at version "([^"]*)"$/,
    async (url: string, version: string) => {
      await send(
        "PATCH",
        url,
        JSON.stringify({
          schema: { ...ftmSchemaFixture(), "x-schema-version": version },
        }),
      );
    },
  );

  given(/^"([^"]*)" serves the schema:$/, (url: string, json: string) => {
    ctx.schemas.serve(url, JSON.parse(json) as Record<string, unknown>);
  });

  given(
    /^"([^"]*)" serves the FTM schema at version "([^"]*)"$/,
    (url: string, version: string) => {
      ctx.schemas.serve(url, {
        ...ftmSchemaFixture(),
        "x-schema-version": version,
      });
    },
  );

  given(
    /^fetching "([^"]*)" fails with "(.*)"$/,
    (url: string, reason: string) => {
      ctx.schemas.fail(url, reason);
    },
  );

  then(
    /^the schema should have been fetched from "([^"]*)"$/,
    (url: string) => {
      expect(ctx.schemas.requests).toEqual([url]);
    },
  );

  then("no schema should have been fetched", () => {
    expect(ctx.schemas.requests).toEqual([]);
  });

  then(
    /^the response field "(.*)" should be the same as the response field "(.*)"$/,
    (path: string, other: string) => {
      expect(field(path)).toEqual(field(other));
    },
  );

  then(
    /^the response field "(.*)" should include an item matching:$/,
    (path: string, json: string) => {
      expect(field(path)).toEqual(
        expect.arrayContaining([
          expect.objectContaining(JSON.parse(fill(json)) as object),
        ]),
      );
    },
  );

  then(
    /^no problem of the response should be for the language "(.*)"$/,
    (lang: string) => {
      expect(
        (field("problems") as { langCode: string }[]).filter(
          (problem) => problem.langCode === lang,
        ),
      ).toEqual([]);
    },
  );

  then(
    /^the response field "(.*)" should be one more than the response field "(.*)"$/,
    (path: string, other: string) => {
      expect(typeof field(other)).toBe("number");
      expect(field(path)).toBe(Number(field(other)) + 1);
    },
  );

  then(/^the response field "(.*)" should be absent$/, (path: string) => {
    expect(field(path)).toBeUndefined();
  });

  /** The English starter document, its levels cycled to `levels` entries when given (a full-size document). */
  const starterDocument = (levels?: number): Record<string, unknown> => {
    const document = ftmEnglishStarterFixture();
    const starter = document["Levels"];
    if (levels !== undefined && Array.isArray(starter)) {
      document["Levels"] = Array.from(
        { length: levels },
        (_, i): unknown => starter[i % starter.length],
      );
    }
    return document;
  };

  when(
    /^I POST the English starter fixture as "([^"]*)" in "([^"]*)" to "([^"]*)"$/,
    async (name: string, lang: string, url: string) => {
      await send(
        "POST",
        url,
        JSON.stringify({ name, langCode: lang, data: starterDocument() }),
      );
    },
  );

  when(
    /^I POST the English starter fixture with (\d+) levels as "([^"]*)" in "([^"]*)" to "([^"]*)"$/,
    async (levels: string, name: string, lang: string, url: string) => {
      await send(
        "POST",
        url,
        JSON.stringify({
          name,
          langCode: lang,
          data: starterDocument(Number(levels)),
        }),
      );
    },
  );

  when(
    /^I PATCH "([^"]*)" with the English starter fixture titled "([^"]*)"$/,
    async (url: string, title: string) => {
      await send(
        "PATCH",
        url,
        JSON.stringify({ data: { ...starterDocument(), title } }),
      );
    },
  );

  then(
    "the response body should be exactly the English starter fixture",
    () => {
      expect(last().text).toBe(JSON.stringify(ftmEnglishStarterFixture()));
    },
  );

  given(/^the API trusts (\d+) proxy hops?$/, async (hops: string) => {
    ctx.dispose();
    ctx = createTestContext({ trustProxy: Number(hops) });
    await ctx.ready;
  });

  when(
    /^I GET "([^"]*)" with the headers:$/,
    async (url: string, rows: { name: string; value: string }[]) => {
      await send(
        "GET",
        url,
        undefined,
        undefined,
        cookie,
        Object.fromEntries(rows.map(({ name, value }) => [name, value])),
      );
    },
  );

  given(/^the public API base is "(.*)"$/, async (base: string) => {
    ctx = createTestContext({ publicApiBase: base });
    await ctx.ready;
  });

  // CLT-131: the game developer spec's public routes, checked against the repository's own files.
  given("the API runs with the MCP endpoint turned off", async () => {
    ctx = createTestContext({
      mcp: { enabled: false, rateMax: 120, writeRateMax: 30 },
    });
    await ctx.ready;
  });

  then(
    /^the response field "(.*)" should be the size of the file "(.*)"$/,
    (path: string, file: string) => {
      expect(field(path)).toBe(readFileSync(file).byteLength);
    },
  );

  then(
    /^the response body should be the bytes of the file "(.*)"$/,
    (file: string) => {
      expect(Buffer.compare(last().body as Buffer, readFileSync(file))).toBe(0);
    },
  );

  then(
    /^the response field "(.*)" should be exactly the English starter fixture$/,
    (path: string) => {
      // Same keys in the same order, strings unchanged.
      expect(JSON.stringify(field(path))).toBe(
        JSON.stringify(ftmEnglishStarterFixture()),
      );
    },
  );

  then(
    /^the error details should contain the path "([^"]*)" with a message mentioning "([^"]*)"(?: and "([^"]*)")?$/,
    (path: string, text: string, more: string | undefined) => {
      const details = (last().body as ErrorBody).error.details;
      if (!Array.isArray(details))
        throw new Error(`No error details in ${JSON.stringify(last().body)}`);
      const matches = (
        details as { path?: unknown; message?: unknown }[]
      ).filter(
        (issue) =>
          issue.path === path &&
          typeof issue.message === "string" &&
          issue.message.includes(text) &&
          (more === undefined || issue.message.includes(more)),
      );
      expect({ details, matches: matches.length }).toMatchObject({
        matches: 1,
      });
    },
  );

  when(
    /^I PATCH "([^"]*)" with the FTM schema still at version "([^"]*)" but also requiring the string "([^"]*)"$/,
    async (url: string, version: string, property: string) => {
      const schema = ftmSchemaFixture();
      const properties = schema["properties"];
      const required = schema["required"];
      if (
        typeof properties !== "object" ||
        properties === null ||
        !Array.isArray(required)
      ) {
        throw new Error(
          "The FTM schema fixture has no top-level properties or required list",
        );
      }
      schema["x-schema-version"] = version;
      schema["properties"] = { ...properties, [property]: { type: "string" } };
      schema["required"] = [...(required as unknown[]), property];
      await send("PATCH", url, JSON.stringify({ schema }));
    },
  );

  when(
    /^I PATCH "([^"]*)" with the English starter fixture plus "([^"]*)" set to "([^"]*)"$/,
    async (url: string, key: string, value: string) => {
      await send(
        "PATCH",
        url,
        JSON.stringify({ data: { ...starterDocument(), [key]: value } }),
      );
    },
  );

  // Schema builder (spec 017) -----------------------------------------------------------------------------------

  type Node = Record<string, unknown>;
  const fieldOf = (definition: Definition, name: string, key: string): Node => {
    const owner = definition.definitions[name];
    if (owner?.type !== "object")
      throw new Error(`The FTM definition has no object definition "${name}"`);
    const found = owner.fields.find((f) => f.key === key);
    if (!found)
      throw new Error(`The FTM definition's "${name}" has no field "${key}"`);
    return found;
  };

  /**
   * The FTM 2.1.0 definition with a change: `the 3.0.0 change` (StoneText a grapheme reference, PromptAudio a sound
   * reference, as the quickstart), `a new title`, `an optional field "<key>"`, or `no change`.
   */
  const ftmDefinitionWith = (change: string, version: string): Definition => {
    const definition = ftmDefinitionFixture();
    definition.schemaVersion = version;
    if (change === "the 3.0.0 change") {
      fieldOf(definition, "stone", "StoneText")["node"] = {
        type: "reference",
        title: "Stone text",
        to: ["grapheme"],
      };
      fieldOf(definition, "prompt", "PromptAudio")["node"] = {
        type: "reference",
        title: "Prompt recording",
        to: ["sound"],
      };
    } else if (change === "a new title") {
      definition.root.title = "Feed The Monster content (retitled)";
    } else if (change.startsWith("an optional field ")) {
      definition.root.fields.push({
        key: change.slice("an optional field ".length).replaceAll('"', ""),
        required: false,
        node: { type: "string" },
      });
    } else if (change !== "no change") {
      throw new Error(`Unknown change "${change}"`);
    }
    return definition;
  };

  when(
    /^I POST the FTM definition with (.+) at "([^"]*)" on (?:no base|base (\d+))( imported from an upload)? to "([^"]*)"$/,
    async (
      change: string,
      version: string,
      base: string | undefined,
      imported: string | undefined,
      url: string,
    ) => {
      const body: Record<string, unknown> = {
        definition: ftmDefinitionWith(change, version),
        baseRevision: base === undefined ? null : Number(base),
      };
      if (imported !== undefined)
        body["importedFrom"] = { source: "import-upload" };
      await send("POST", url, JSON.stringify(body));
    },
  );

  when(
    /^I check the FTM definition with (.+) at "([^"]*)" at "([^"]*)"$/,
    async (change: string, version: string, url: string) => {
      await send(
        "POST",
        url,
        JSON.stringify({ definition: ftmDefinitionWith(change, version) }),
      );
    },
  );

  when(
    /^I create the app "([^"]*)" at "([^"]*)" with the FTM definition with (.+) at "([^"]*)"$/,
    async (name: string, appUrl: string, change: string, version: string) => {
      await send(
        "POST",
        "/api/apps",
        JSON.stringify({
          name,
          url: appUrl,
          definition: ftmDefinitionWith(change, version),
        }),
      );
    },
  );

  when(
    /^I import the FTM schema fixture by upload to "([^"]*)"$/,
    async (url: string) => {
      await send(
        "POST",
        url,
        JSON.stringify({ from: "upload", schema: ftmSchemaFixture() }),
      );
    },
  );

  then(
    /^the response field "(.*)" should be exactly the FTM definition fixture$/,
    (path: string) => {
      expect(JSON.stringify(field(path))).toBe(
        JSON.stringify(ftmDefinitionFixture()),
      );
    },
  );

  then(
    /^the response field "(.*)" should be a list whose "(.*)" values are "(.*)"$/,
    (path: string, key: string, values: string) => {
      const items = field(path);
      if (!Array.isArray(items))
        throw new Error(`${path} is not a list: ${JSON.stringify(items)}`);
      expect(
        items.map((item) => String((item as Record<string, unknown>)[key])),
      ).toEqual(values === "" ? [] : values.split(", "));
    },
  );

  then(
    /^the response list should have "(.*)" values "(.*)"$/,
    (key: string, values: string) => {
      expect(
        list().map((item) => String((item as Record<string, unknown>)[key])),
      ).toEqual(values === "" ? [] : values.split(", "));
    },
  );

  then(
    /^the response field "(.*)" should contain an item with "(.*)" equal to (.+)$/,
    (path: string, key: string, json: string) => {
      const items = field(path);
      if (!Array.isArray(items))
        throw new Error(`${path} is not a list: ${JSON.stringify(items)}`);
      expect(
        items.some(
          (item) =>
            JSON.stringify((item as Record<string, unknown>)[key]) ===
            JSON.stringify(JSON.parse(json)),
        ),
      ).toBe(true);
    },
  );

  then(
    /^the response field "(.*)" should be exactly the compiled schema of the FTM definition fixture$/,
    (path: string) => {
      // Same keys in the same order: the seeded app holds its version 1's compiled authoring schema (spec 017).
      expect(JSON.stringify(field(path))).toBe(
        JSON.stringify(ftmSchemaVersionFixture().compiled),
      );
    },
  );

  then(
    /^the response field "(.*)" should be exactly the FTM schema fixture$/,
    (path: string) => {
      // Same keys in the same order: the stored schema comes back as it was sent.
      expect(JSON.stringify(field(path))).toBe(
        JSON.stringify(ftmSchemaFixture()),
      );
    },
  );

  // Content versions (spec 017) ---------------------------------------------------------------------------------

  /** The seeded base phonics ids (phonics fixtures: `<prefix>-0000-4000-8000-0000000000NN`, NN = the letter's position). */
  const seededId = (prefix: string, letter: string): string => {
    const position = "abcdefghijklmnopqrstuvwxyz".indexOf(letter) + 1;
    return `${prefix}-0000-4000-8000-${String(position === 0 ? 1 : position).padStart(12, "0")}`;
  };

  /**
   * The English starter converted for "the 3.0.0 change": each StoneText becomes a reference to the seeded grapheme of
   * its letter, each PromptAudio a reference to the seeded sound of its prompt's letter ("a" for anything else).
   */
  const starterFor300 = (): Record<string, unknown> => {
    const document = starterDocument();
    const letterOf = (value: unknown): string =>
      typeof value === "string" && /^[a-z]$/.test(value) ? value : "a";
    const visit = (value: unknown): void => {
      if (Array.isArray(value)) {
        value.forEach(visit);
        return;
      }
      if (typeof value !== "object" || value === null) return;
      const node = value as Record<string, unknown>;
      if ("StoneText" in node)
        node["StoneText"] = {
          type: "grapheme",
          id: seededId("10000000", letterOf(node["StoneText"])),
        };
      if ("PromptAudio" in node)
        node["PromptAudio"] = {
          type: "sound",
          id: seededId("30000000", letterOf(node["PromptText"])),
        };
      Object.values(node).forEach(visit);
    };
    visit(document);
    return document;
  };

  when(
    /^I POST the English starter fixture converted to the 3.0.0 change as "([^"]*)" in "([^"]*)" for schema revision (\d+) to "([^"]*)"$/,
    async (name: string, lang: string, revision: string, url: string) => {
      await send(
        "POST",
        url,
        JSON.stringify({
          name,
          langCode: lang,
          schemaRevision: Number(revision),
          data: starterFor300(),
        }),
      );
    },
  );

  when(
    /^I POST the English starter fixture as "([^"]*)" in "([^"]*)" for schema revision (\d+) to "([^"]*)"$/,
    async (name: string, lang: string, revision: string, url: string) => {
      await send(
        "POST",
        url,
        JSON.stringify({
          name,
          langCode: lang,
          schemaRevision: Number(revision),
          data: starterDocument(),
        }),
      );
    },
  );

  when(
    /^I PATCH "([^"]*)" with the English starter fixture converted to the 3.0.0 change for schema revision (\d+)$/,
    async (url: string, revision: string) => {
      await send(
        "PATCH",
        url,
        JSON.stringify({
          schemaRevision: Number(revision),
          data: starterFor300(),
        }),
      );
    },
  );

  when(
    /^I PATCH "([^"]*)" with the English starter fixture titled "([^"]*)" for schema revision (\d+)$/,
    async (url: string, title: string, revision: string) => {
      await send(
        "PATCH",
        url,
        JSON.stringify({
          schemaRevision: Number(revision),
          data: { ...starterDocument(), title },
        }),
      );
    },
  );

  when(
    /^I PATCH "([^"]*)" with the English starter fixture converted to the 3.0.0 change for schema revision (\d+) based on "([^"]*)"$/,
    async (url: string, revision: string, versionId: string) => {
      await send(
        "PATCH",
        url,
        JSON.stringify({
          schemaRevision: Number(revision),
          data: starterFor300(),
          basedOnVersionId: fill(versionId),
        }),
      );
    },
  );

  then(
    /^every item of the response field "([^"]*)" should have a "([^"]*)" matching "(.*)"$/,
    (path: string, key: string, pattern: string) => {
      const items = field(path);
      if (!Array.isArray(items) || items.length === 0)
        throw new Error(`Expected a non-empty list at ${path}`);
      for (const item of items)
        expect(String((item as Record<string, unknown>)[key])).toMatch(
          new RegExp(pattern),
        );
    },
  );

  /** Response bodies and fields remembered as exact JSON text. */
  const rememberedJson = new Map<string, string>();

  given(/^I remember the response body as "([^"]*)"$/, (name: string) => {
    rememberedJson.set(name, last().text);
  });

  then(
    /^the response body should be exactly the remembered "([^"]*)"$/,
    (name: string) => {
      expect(last().text).toBe(rememberedJson.get(name));
    },
  );

  given(
    /^I remember the response field "([^"]*)" as the JSON "([^"]*)"$/,
    (path: string, name: string) => {
      rememberedJson.set(name, JSON.stringify(field(path)));
    },
  );

  then(
    /^the response field "([^"]*)" should be exactly the remembered JSON "([^"]*)"$/,
    (path: string, name: string) => {
      expect(JSON.stringify(field(path))).toBe(rememberedJson.get(name));
    },
  );

  // The previous release (spec 017, contract §8.3.4): it writes apps and contents without this release's bookkeeping.
  let previousEdits = 0;

  given(
    /^the previous release registered the app "([^"]*)" at "([^"]*)" with the schema:$/,
    async (name: string, url: string, json: string) => {
      const schema = JSON.parse(fill(json)) as Record<string, unknown>;
      const at = new Date("2026-10-20T00:00:00.000Z");
      const row = await ctx.repositories.apps.insertApp({
        id: randomUUID(),
        name,
        url,
        schema,
        schemaVersion: String(schema["x-schema-version"]),
        schemaFetchedAt: null,
        activeSchemaId: null,
        engineSlug: null,
        createdAt: at,
        updatedAt: at,
        createdBy: "admin@curiouslearning.org",
      });
      if (typeof row !== "object")
        throw new Error(`The app was not stored: ${row}`);
      remembered["previousApp"] = row.id;
    },
  );

  given(
    /^the previous release wrote the FTM schema at version "([^"]*)" into the app "([^"]*)"$/,
    async (version: string, appId: string) => {
      const written = await ctx.repositories.apps.updateApp(fill(appId), {
        schema: { ...ftmSchemaFixture(), "x-schema-version": version },
        schemaVersion: version,
      });
      if (typeof written !== "object")
        throw new Error(`The app was not updated: ${written}`);
    },
  );

  given(
    /^the previous release edited the content "([^"]*)" with the English starter fixture titled "([^"]*)"(?: stamped "([^"]*)")?$/,
    async (contentId: string, title: string, stamp: string | undefined) => {
      // It writes the mirror, its stamp and updatedAt, never syncedAt.
      const current = await ctx.repositories.apps.findContent(fill(contentId));
      if (!current) throw new Error(`No content ${contentId}`);
      const app = await ctx.repositories.apps.findApp(current.appId);
      const written = await ctx.repositories.apps.updateContent(current.id, {
        data: { ...starterDocument(), title },
        schemaVersion: stamp ?? app?.schemaVersion ?? current.schemaVersion,
        // A later time for every edit, so each one differs from the sync time this release recorded.
        updatedAt: new Date(
          Date.parse("2026-10-21T00:00:00.000Z") +
            60_000 * (previousEdits += 1),
        ),
        updatedBy: "editor@curiouslearning.org",
        syncedAt: current.syncedAt,
      });
      if (typeof written !== "object")
        throw new Error(`The content was not updated: ${written}`);
    },
  );

  given(
    /^the previous release wrote the FTM schema still at version "([^"]*)" but also requiring the string "([^"]*)" into the app "([^"]*)"$/,
    async (version: string, property: string, appId: string) => {
      const schema = ftmSchemaFixture();
      const properties = schema["properties"];
      const required = schema["required"];
      if (
        typeof properties !== "object" ||
        properties === null ||
        !Array.isArray(required)
      )
        throw new Error("Unexpected FTM schema fixture");
      schema["x-schema-version"] = version;
      schema["properties"] = { ...properties, [property]: { type: "string" } };
      schema["required"] = [...(required as unknown[]), property];
      const written = await ctx.repositories.apps.updateApp(fill(appId), {
        schema,
        schemaVersion: version,
      });
      if (typeof written !== "object")
        throw new Error(`The app was not updated: ${written}`);
    },
  );

  given(
    /^the previous release edited the content "([^"]*)" with:$/,
    async (contentId: string, json: string) => {
      const current = await ctx.repositories.apps.findContent(fill(contentId));
      if (!current) throw new Error(`No content ${contentId}`);
      const written = await ctx.repositories.apps.updateContent(current.id, {
        data: JSON.parse(fill(json)) as Record<string, unknown>,
        updatedAt: new Date(
          Date.parse("2026-10-21T00:00:00.000Z") +
            60_000 * (previousEdits += 1),
        ),
        updatedBy: "editor@curiouslearning.org",
        syncedAt: current.syncedAt,
      });
      if (typeof written !== "object")
        throw new Error(`The content was not updated: ${written}`);
    },
  );

  given(
    /^the grapheme "([^"]*)" is deleted behind the guard$/,
    async (id: string) => {
      // As a delete racing a content save would have left it before the atomic guard (research R13): the reference rows
      // stay. The guard now refuses the repository's delete, so the row goes behind it.
      const graphemeId = fill(id);
      if (hasTestDatabase()) {
        const { db } = testDatabase();
        await db.execute(
          sql`delete from grapheme_sounds where grapheme_id = ${graphemeId}`,
        );
        await db.execute(sql`delete from graphemes where id = ${graphemeId}`);
        return;
      }
      const deleted = await mockDeleteGraphemeBehindGuard(
        ctx.repositories.phonics,
        graphemeId,
      );
      if (typeof deleted !== "object")
        throw new Error(
          `The grapheme was not deleted: ${JSON.stringify(deleted)}`,
        );
    },
  );

  // The previous release's schema checks (016 head): strict Ajv 2020 knowing x-schema-version and x-cms-source only.
  const previousReleaseValidator = (schema: Record<string, unknown>) => {
    const ajv = new Ajv2020({ strict: true, allErrors: true });
    ajv.addKeyword({ keyword: "x-schema-version", schemaType: "string" });
    ajv.addKeyword({ keyword: "x-cms-source" });
    return ajv.compile(schema);
  };
  const storedSchemaOf = async (
    appId: string,
  ): Promise<Record<string, unknown>> => {
    const app = await ctx.repositories.apps.findApp(fill(appId));
    if (!app) throw new Error(`No app ${appId}`);
    return app.schema;
  };
  /** The 3.0.0 starter, or a variant the 3.0.0 schema refuses. */
  const starter300Variant = (variant: string): Record<string, unknown> => {
    const doc = starterFor300();
    const levels = doc["Levels"] as {
      Puzzles: { targetstones: Record<string, unknown>[] }[];
    }[];
    const stone = levels[0]?.Puzzles[0]?.targetstones[0];
    if (!stone) throw new Error("Unexpected starter shape");
    if (variant === 'with StoneText "a"') stone["StoneText"] = "a";
    else if (variant === 'with a StoneText id "a"')
      stone["StoneText"] = { type: "grapheme", id: "a" };
    else if (variant === 'with a StoneText of type "word"')
      stone["StoneText"] = { type: "word", id: seededId("10000000", "a") };
    else if (variant !== "") throw new Error(`Unknown variant ${variant}`);
    return doc;
  };

  then(
    /^the stored schema of the app "([^"]*)" should hold no "x-cms-ref"$/,
    async (appId: string) => {
      expect(JSON.stringify(await storedSchemaOf(appId))).not.toContain(
        "x-cms-ref",
      );
    },
  );

  then(
    /^the response field "([^"]*)" should be exactly the compiled schema of revision (\d+) of the app "([^"]*)"$/,
    async (path: string, revision: string, appId: string) => {
      const version = await ctx.repositories.apps.findSchemaVersion(
        fill(appId),
        Number(revision),
      );
      expect(JSON.stringify(field(path))).toBe(
        JSON.stringify(version?.compiled),
      );
    },
  );

  then(
    /^with the previous release's keywords the stored schema of the app "([^"]*)", like the compiled schema of its revision (\d+), should judge:$/,
    async (
      appId: string,
      revision: string,
      rows: { document: string; valid: string }[],
    ) => {
      const mirror = previousReleaseValidator(await storedSchemaOf(appId));
      const version = await ctx.repositories.apps.findSchemaVersion(
        fill(appId),
        Number(revision),
      );
      if (!version) throw new Error("No such revision");
      const full = new Ajv2020({ strict: true, allErrors: true });
      full.addKeyword({ keyword: "x-schema-version", schemaType: "string" });
      full.addKeyword({ keyword: "x-cms-source" });
      full.addKeyword({ keyword: "x-cms-ref" });
      const compiled = full.compile(version.compiled);
      for (const { document, valid } of rows) {
        const doc = starter300Variant(
          document.replace(/^the 3\.0\.0 starter ?/, ""),
        );
        expect({
          document,
          mirror: mirror(doc),
          compiled: compiled(doc),
        }).toEqual({
          document,
          mirror: valid === "yes",
          compiled: valid === "yes",
        });
      }
    },
  );

  given(
    /^the previous release, validating against the stored schema, edited the content "([^"]*)" with the 3\.0\.0 starter titled "([^"]*)"$/,
    async (contentId: string, title: string) => {
      const current = await ctx.repositories.apps.findContent(fill(contentId));
      if (!current) throw new Error(`No content ${contentId}`);
      const app = await ctx.repositories.apps.findApp(current.appId);
      if (!app) throw new Error("No app");
      const data = { ...starterFor300(), title };
      expect(previousReleaseValidator(app.schema)(data)).toBe(true);
      const written = await ctx.repositories.apps.updateContent(current.id, {
        data,
        schemaVersion: app.schemaVersion,
        updatedAt: new Date(
          Date.parse("2026-10-21T00:00:00.000Z") +
            60_000 * (previousEdits += 1),
        ),
        updatedBy: "editor@curiouslearning.org",
        syncedAt: current.syncedAt,
      });
      if (typeof written !== "object")
        throw new Error(`The content was not updated: ${written}`);
    },
  );

  given(
    /^the previous release PATCHed the stored schema of the app "([^"]*)" back at version "([^"]*)"$/,
    async (appId: string, version: string) => {
      // What its PATCH does: the schema must compile with its keywords; it is stored as sent.
      const schema = {
        ...(await storedSchemaOf(appId)),
        "x-schema-version": version,
      };
      previousReleaseValidator(schema);
      const written = await ctx.repositories.apps.updateApp(fill(appId), {
        schema,
        schemaVersion: version,
      });
      if (typeof written !== "object")
        throw new Error(`The app was not updated: ${written}`);
    },
  );

  when("the CMS starts again", async () => {
    await ctx.restart();
  });

  then(
    /^the content "([^"]*)" should have (\d+) content versions?$/,
    async (id: string, count: string) => {
      expect(
        await ctx.repositories.apps.listContentVersions(fill(id)),
      ).toHaveLength(Number(count));
    },
  );

  given(
    /^the previous release created the content "([^"]*)" in "([^"]*)" of the app "([^"]*)"(?: stamped "([^"]*)")? with:$/,
    async (
      name: string,
      lang: string,
      appId: string,
      stamp: string | undefined,
      json: string,
    ) => {
      // Written without a content version, as the previous release does (contract §8.3.4).
      const app = await ctx.repositories.apps.findApp(fill(appId));
      if (!app) throw new Error(`No app ${appId}`);
      const at = new Date("2026-10-20T00:00:00.000Z");
      const row = await ctx.repositories.apps.insertContent({
        id: randomUUID(),
        appId: app.id,
        name,
        langCode: lang,
        schemaVersion: stamp ?? app.schemaVersion,
        data: JSON.parse(fill(json)) as Record<string, unknown>,
        createdAt: at,
        updatedAt: at,
        createdBy: "editor@curiouslearning.org",
        updatedBy: "editor@curiouslearning.org",
        syncedAt: null,
      });
      if (typeof row !== "object" || "referencesGone" in row)
        throw new Error(`The content was not stored: ${JSON.stringify(row)}`);
      // The previous release knows nothing of the sync time.
      await ctx.repositories.apps.updateContent(row.id, { syncedAt: null });
      remembered["legacy"] = row.id;
    },
  );

  then(
    /^the response should validate against the public schema of revision (\d+) of the app "([^"]*)"$/,
    async (revision: string, appId: string) => {
      const version = await ctx.repositories.apps.findSchemaVersion(
        fill(appId),
        Number(revision),
      );
      if (!version) throw new Error(`No revision ${revision} of ${appId}`);
      const ajv = new Ajv2020({ strict: true, allErrors: true });
      ajv.addKeyword({ keyword: "x-schema-version", schemaType: "string" });
      const validate = ajv.compile(version.publicSchema);
      expect({
        valid: validate(last().body),
        errors: validate.errors ?? [],
      }).toEqual({ valid: true, errors: [] });
    },
  );
};

/** Binds a sibling `*.api.feature` to the shared API steps. */
export function bindApiFeature(dir: string, file: string): void {
  autoBindSteps([loadFeature(featurePath(dir, file))], [apiSteps]);
}
