import { randomUUID } from 'node:crypto';
import express, { type Express, type RequestHandler, type Router } from 'express';
import { activityLibraryModule } from '@/features/activity-library';
import { auditLogModule, recordChanges, toolChangeRecorder, type AuditChangeRecorder } from '@/features/audit-log';
import { homeModule } from '@/features/home';
import { reviewModule } from '@/features/review';
import {
  appsAdminTools,
  appsModule,
  appsTools,
  createHttpSchemaFetcher,
  isReferenceKind,
  PUBLIC_CONTENTS_PATH,
  REFERENCE_KINDS,
  startUpSync,
  type SchemaFetcher,
} from '@/features/apps';
import { contentItemsModule, createContentItemProvenance, contentItemsTools, type ContentItemsModuleDeps, type UploadLimits } from '@/features/content-items';
import { DEVELOPER_SPEC_PATH, developerSpecModule, developerSpecTools, loadDeveloperSpec } from '@/features/developer-spec';
import { enginesModule, enginesTools, type EnginesServiceDeps } from '@/features/engines';
import { requirementsModule, requirementsTools, requirementsWriteTools } from '@/features/requirements';
import { healthModule } from '@/features/health';
import { languagesModule, languagesTools, type LanguagesServiceDeps } from '@/features/languages';
import { manifestsModule } from '@/features/manifests';
import { createGameManifestsService, createQaLocation, ensureLanguageManifests, gameManifestsModule, gameManifestsTools } from '@/features/game-manifests';
import { reviewAssignmentsModule, reviewAssignmentsTools } from '@/features/review-assignments';
import { groupsModule } from '@/features/groups';
import {
  createMcpRegistry,
  DEFAULT_MAX_RESULT_BYTES,
  mcpRequestLimiter,
  mcpRouter,
  setMcpContext,
  type McpConfig,
  type McpRegistry,
} from '@/features/mcp';
import { createBearerStrategy, createTokenPrincipalResolver, createTokenVerifier, mcpTokensModule } from '@/features/mcp-tokens';
import { mcpOAuthModule, OAUTH_ACCESS_PREFIX, resourceMetadataUrl } from '@/features/mcp-oauth';
import {
  createLanguageAppsBuilder,
  languageAppsModule,
  languageAppsTools,
  loadLanguageAppsInputs,
  pickLiveVersion,
  type LanguageAppOverridesDeps,
} from '@/features/language-apps';
import { languageAssetsModule } from '@/features/language-assets';
import { createRecordingWorklistService, recordingWorklistModule, recordingWorklistTools } from '@/features/recording-worklist';
import {
  createApplyGate,
  libraryModule,
  libraryReferenceProjector,
  libraryTools,
  matchReferencesByKey,
  PUBLIC_SENTENCE_AUDIO_PATH,
  PUBLIC_SYLLABLE_AUDIO_PATH,
  type LibraryAssetRecord,
  type LibraryProjected,
  type LibraryReferenceType,
  type RegistryAsset,
} from '@/features/library';
import {
  phonicsModule,
  phonicsReferenceProjector,
  PUBLIC_GRAPHEME_AUDIO_PATH,
  PUBLIC_WORD_AUDIO_PATH,
  type Projected,
  type ReferenceTarget,
} from '@/features/phonics';
import { SeedLanguageFromTemplate } from '@/workflows/seed-language-from-template';
import { previewsModule } from '@/features/previews';
import { publishingModule } from '@/features/publishing';
import {
  createRevisionPackReferences,
  createShippedVersionReader,
  createRevisionsService,
  createV2SnapshotLoader,
  revisionsModule,
  revisionsTools,
  type RevisionsServiceDeps,
} from '@/features/revisions';
import { createV2Validator, languagePath } from '@/features/v2-format';
import { sessionModule, type AuthProviderName, type FirebaseAuthOptions } from '@/features/session';
import { createTestHeaderStrategy, createUserDirectory, ensureTestAllowlist, MOCK_USER_HEADER, usersModule } from '@/features/users';
import { createAuthProvider, EDITOR_ROLES, hasRole, headersOf, requireAuth, requireSession, requireStaff, type AuthProvider, type AuthStrategy, type UsersById } from '@/shared/auth/auth';
import type { AssetType } from '@/shared/data/asset-registry';
import type { Repositories } from '@/shared/data/repositories';
import { createNoopCdnPurger, type CdnPurger } from '@/shared/cdn/cdn-purger';
import { createCors, type CorsOptions } from '@/shared/http/cors';
import { refuseNul } from '@/shared/http/nul';
import { requireTrustedOrigin } from '@/shared/http/origin-check';
import { errorHandler, notFoundHandler } from '@/shared/http/error-handler';
import { createLogger, requestLogger, type Logger } from '@/shared/http/logging';
import { NotFoundError, OAuthError, TooManyRequestsError, UnauthorizedError } from '@/shared/http/errors';
import { publicBaseOf } from '@/shared/http/public-base';
import { createRateLimiter, createRefusalLimiter, type RefusalLimiter } from '@/shared/http/rate-limit';
import { securityHeaders } from '@/shared/http/security-headers';

/** The language whose words and sentences seed a new language. */
const TEMPLATE_LANGUAGE = 'en';

export interface AppDeps {
  repositories: Repositories;
  /** Which sign-in POST /api/session offers: `mock` (dev only) or `firebase` (Google through Firebase, spec 012). */
  authProvider: AuthProviderName;
  /** Required when `authProvider` is `firebase`: the public web config (and, in tests, local keys and a clock). */
  firebase?: FirebaseAuthOptions | undefined;
  /** Honour the `X-Mock-User` test header (tests only). */
  testIdentity?: { defaultEmail: string | null } | undefined;
  /** Mark the session cookie `Secure` (production behind HTTPS). */
  secureCookies?: boolean;
  /** Upload size limits in bytes (default 200 MB ZIP, 2 MB icon, 5 MB phonics media file). */
  uploadLimits?: (Partial<UploadLimits> & { media?: number | undefined }) | undefined;
  /** Structured JSON logger (default: info level to stdout). */
  logger?: Logger;
  /**
   * Readiness turns 503 while draining (set by the shutdown controller). `checks` are added next to the object store
   * (DATA_SOURCE=postgres adds `database`, a `select 1`).
   */
  readiness?: { isDraining: () => boolean; checks?: Record<string, () => Promise<unknown>> };
  /** Per-IP limits per minute (default: enabled, 300 general, 10 for sign-in and token creation). */
  rateLimits?: RateLimits;
  cors: CorsOptions;
  /** Express `trust proxy` hop count. */
  trustProxy?: number;
  /** Send Strict-Transport-Security (production behind HTTPS). */
  hsts?: boolean;
  /**
   * Loads an app's schema from `<app url>/content-schema.json` (contract v2 §4). Default: the real HTTP fetcher, in
   * every data source; tests pass a stub so nothing reaches the network.
   */
  schemaFetcher?: SchemaFetcher | undefined;
  /** PUBLIC_API_BASE: the origin of public content and audio URLs (default: the request's origin). */
  publicApiBase?: string | undefined;
  /**
   * MCP_ENABLED and the MCP rate limits (spec 021), and MCP_MAX_RESULT_BYTES (CLT-158); the defaults are on, 120, 30
   * and 256 KB. Read by the `/api/mcp` mount and the gameplay data tools.
   */
  mcp?: McpConfig;
  /**
   * MCP_UPSERT_CONCURRENCY (default 1): how many `library_upsert_assets` applies run at once in this process, and how long
   * one waits for its turn (`waitMs`, default 15 s) before it is refused with CONFLICT (spec 021, research R19).
   */
  libraryUpsert?: { concurrency: number; waitMs?: number };
  /**
   * REVIEWERS_ENABLED: whether an admin may give anyone a reviewer role (Git Issue #61) and whether review assignments
   * exist (Git Issue #62). Default: false.
   */
  reviewersEnabled?: boolean;
  /** PACK_MAX_FILES / PACK_MAX_BYTES: the size and file-count limits of an uploaded pack (spec 028; default 2000, 300 MiB). */
  packLimits?: { maxFiles?: number; maxBytes?: number } | undefined;
  /**
   * Aborted when the server starts shutting down (src/server.ts): running pack extractions stop starting writes,
   * remove what they wrote and answer 503 (spec 028, FR-017). Never tied to a client connection.
   */
  shutdownSignal?: AbortSignal | undefined;
  /**
   * Publishing (spec 032): the CDN purger (default: does nothing until CLT-216), the publish clock (default: the real
   * one) and the name recorded as each revision's bucket (`contentTarget`: the GCS content bucket, `local`, or the
   * default `memory`). Never decides where files go: that is `repositories.contentObjects`.
   */
  /** `qaRoot` (#122): where promote writes QA files in the content bucket; default `static/qa`, never inside `static/v2`. */
  revisions?: { purger?: CdnPurger; now?: () => Date; contentTarget?: string; qaRoot?: string } | undefined;
}

export interface RateLimits {
  enabled: boolean;
  /** General limit for /api (previews exempt). */
  max: number;
  /** Strict limit for POST /api/session, POST /api/mcp-tokens and POST /api/oauth/authorize (shared bucket). */
  authMax: number;
  /**
   * Limit for the OAuth calls MCP clients make from their servers: POST /api/oauth/register, /token and /revoke
   * (spec 025; default 60). Claude's calls come from Anthropic's shared addresses, so this bucket is separate.
   */
  oauthMax?: number;
  windowMs?: number;
  now?: () => number;
}

/** The `/api/mcp` mount's body limit: tool inputs are small, but a batch of audio-less assets is not tiny. */
export const MCP_JSON_LIMIT = '8mb';

const DEFAULT_MCP_CONFIG: McpConfig = { enabled: true, rateMax: 120, writeRateMax: 30 };

const DEFAULT_RATE_LIMITS: RateLimits = { enabled: true, max: 300, authMax: 10, oauthMax: 60 };

/** The OAuth calls of MCP clients' servers (spec 025), limited by `RateLimits.oauthMax`. */
const OAUTH_CLIENT_PATHS = ['/api/oauth/register', '/api/oauth/token', '/api/oauth/revoke'];

/** Paths under /api (relative to it) that the general per-IP limit skips: they have limits of their own. */
const GENERAL_LIMIT_EXEMPT = ['/previews', '/mcp', ...OAUTH_CLIENT_PATHS.map((path) => path.slice('/api'.length))];

/** Reads per IP and window of a draft preview's gameplay document (Git Issue #57), never more than the general limit. */
const DRAFT_DOCUMENT_MAX = 60;

function createDraftDocumentLimit({ enabled, max, windowMs = 60_000, now }: RateLimits): RequestHandler {
  if (!enabled) return (_req, _res, next) => { next(); };
  return createRateLimiter({ max: Math.min(max, DRAFT_DOCUMENT_MAX), windowMs, ...(now ? { now } : {}) });
}

/**
 * Mounts the limiters before the resources. Previews are exempt: a game loads many assets through its capability URL.
 * Their one expensive read has its own limit, in the previews router (`createDraftDocumentLimit`).
 */
function mountRateLimits(app: Express, { enabled, max, authMax, oauthMax = 60, windowMs = 60_000, now }: RateLimits): void {
  if (!enabled) return;
  const clock = now ? { now } : {};
  const general = createRateLimiter({ max, windowMs, ...clock });
  const auth = createRateLimiter({ max: authMax, windowMs, ...clock });
  app.use('/api', (req, res, next) => {
    // `req.path` is relative to /api here. Previews load many assets through one capability URL. The MCP endpoint and
    // the OAuth calls of MCP clients' servers have limits of their own (per owner; RATE_LIMIT_OAUTH_MAX), and all of
    // Claude's traffic comes from Anthropic's shared addresses, so a per-IP count would throttle every member at once
    // (spec 025, research R11). The token paste (POST /api/oauth/authorize) stays under both this and the auth limit.
    if (GENERAL_LIMIT_EXEMPT.some((prefix) => isUnder(req.path, prefix))) {
      next();
      return;
    }
    general(req, res, next);
  });
  app.post('/api/session', auth);
  app.post('/api/mcp-tokens', auth);
  // Pasting an MCP token on the authorize page is a guessing target, like signing in.
  app.post('/api/oauth/authorize', auth);
  // OAuth clients parse RFC 6749 bodies, so this bucket's 429 is an OAuthError (its RateLimit headers are already set).
  const oauthClients = createRateLimiter({ max: oauthMax, windowMs, ...clock });
  app.post(OAUTH_CLIENT_PATHS, (req, res, next) => {
    try {
      oauthClients(req, res, next);
    } catch (error: unknown) {
      if (error instanceof TooManyRequestsError) throw new OAuthError('temporarily_unavailable', 'Too many requests. Retry later', 429);
      throw error;
    }
  });
}

/**
 * `public` = no credential; `signed-in` = a session or a bearer token;
 * `session` = a signed-in session only (token and user management); `token` = an MCP token only (a session cookie or
 * test header does not count), with the caller's tool context left in `res.locals` (spec 021).
 */
export type Access = 'public' | 'signed-in' | 'session' | 'token';

/** One resource mounted on the app. The contract test compares this table with docs/openapi.yaml. */
export interface Mount {
  path: string;
  access: Access;
  router: Router;
  /**
   * true: the reviewer roles may call it (Git Issue #61), as far as its routes' own role guards let them. Without it a
   * `signed-in` or `session` mount refuses them, so a new mount is closed to reviewers until someone opens it.
   */
  reviewers?: boolean;
  /**
   * Its own JSON body limit (e.g. `5mb`), instead of the global 100 kB. Such bodies are parsed after the access guard,
   * so only authenticated callers can send large ones.
   */
  jsonLimit?: string;
  /** With `jsonLimit`: false refuses compressed (`Content-Encoding`) bodies, 415 (the default accepts gzip and deflate). */
  jsonInflate?: boolean;
  /** Run after the access guard and before the body is parsed (cheap, per-caller checks such as a rate limit). */
  beforeBody?: RequestHandler[];
  /** Readable from any origin without credentials (`Access-Control-Allow-Origin: *`), preflights included. */
  anyOrigin?: boolean;
  /**
   * `Cache-Control` for every response under the path, set before CORS and the rate limiter so preflights, 429s and
   * errors carry it too.
   */
  cacheControl?: string;
  /** false: the mount stays (and stays documented) but answers 404 to every method, before any guard. */
  enabled?: boolean;
  /**
   * false: the mount refuses U+0000 in its own answer format (MCP's JSON-RPC tool errors, OAuth's RFC bodies and page),
   * so the shared check (`refuseNul`, Git Issue #149) does not run on it. Default true.
   */
  nulCheck?: boolean;
}

/**
 * Git Issue #118: the mounts whose writes are audit entries (`change`), recorded once per request in front of the
 * router. Public mounts change no content (sign-in, OAuth, previews), and the token mount is MCP, whose write tools the
 * registry records one by one (`onWrite`). audit-log.coverage.feature checks every documented write against this.
 */
export const recordsChanges = (access: Access): boolean => access === 'signed-in' || access === 'session';

/** Whether `path` is `prefix` or under it; routing ignores case, so this does too. */
const isUnder = (path: string, prefix: string): boolean => {
  const lower = path.toLowerCase();
  const own = prefix.toLowerCase();
  return lower === own || lower.startsWith(`${own}/`);
};

/** The global JSON body limit. */
export const DEFAULT_JSON_LIMIT = '100kb';
/** Bodies under /api/apps: content documents (a full FTM language file is about 0.7–2 MB) and schemas. */
export const APPS_JSON_LIMIT = '5mb';
/** `APPS_JSON_LIMIT` in bytes: also the largest document the gameplay data tools save (CLT-158 T005). */
export const APPS_DOCUMENT_MAX_BYTES = 5 * 1024 * 1024;

export type CmsDeps = Pick<
  AppDeps,
  | 'repositories'
  | 'authProvider'
  | 'firebase'
  | 'testIdentity'
  | 'secureCookies'
  | 'uploadLimits'
  | 'rateLimits'
  | 'logger'
  | 'readiness'
  | 'schemaFetcher'
  | 'publicApiBase'
  | 'mcp'
  | 'libraryUpsert'
  | 'packLimits'
  | 'reviewersEnabled'
  | 'shutdownSignal'
  | 'revisions'
>;

export interface Cms {
  mounts: Mount[];
  /** Resolves callers from their credentials, in strategy order. */
  auth: AuthProvider;
  /** The MCP tool registry; feature modules register their tools on it. */
  mcp: McpRegistry;
  /** Renews a request's session and re-sends its cookie (spec 070); `createApp` runs it for session requests only. */
  sessionRenewal: RequestHandler;
  /** Who stored user ids stand for, removed users included (spec 037-user-ids): the port CLT-180 and CLT-187 wire. */
  usersById: UsersById;
  /** Git Issue #118: the audit log's `change` port, which `createAppWithCms` puts in front of the mounts that record changes. */
  changes: AuditChangeRecorder;
}

type Projector<T extends { type: string; id: string }, P> = (languageCode: string, refs: readonly T[], base: string) => Promise<Map<string, P>>;

const isLibraryReference = (ref: { type: string; id: string }): ref is { type: LibraryReferenceType; id: string } =>
  ref.type === 'syllable' || ref.type === 'sentence';

/**
 * The apps feature's reference port: phonics projects graphemes, words and sounds, the library syllables and sentences
 * (Git Issue #114). Each owner gets only its own kinds; the answers share one map, keyed `type:id`. A kind outside
 * `REFERENCE_KINDS` is an error naming it, before either owner is asked.
 */
export const referenceProjector =
  (phonics: Projector<ReferenceTarget, Projected>, library: Projector<{ type: LibraryReferenceType; id: string }, LibraryProjected>) =>
  async (languageCode: string, refs: readonly { type: string; id: string }[], base: string): Promise<Map<string, Projected | LibraryProjected>> => {
    const unknown = refs.find((ref) => !isReferenceKind(ref.type));
    if (unknown) throw new Error(`Unknown reference kind "${unknown.type}" (allowed: ${REFERENCE_KINDS.join(', ')})`);
    const own = refs.filter(isLibraryReference);
    const rest = refs.filter((ref): ref is ReferenceTarget => !isLibraryReference(ref));
    return new Map<string, Projected | LibraryProjected>([...(await phonics(languageCode, rest, base)), ...(await library(languageCode, own, base))]);
  };

const registryAsset = (row: LibraryAssetRecord | undefined): RegistryAsset | undefined =>
  row ? { id: row.id, key: row.key, type: row.assetType as AssetType, languageCode: row.languageCode } : undefined;

/** Composition root: builds every feature, the auth provider, and wires cross-feature ports. */
export function buildCms({
  repositories: repos,
  authProvider,
  reviewersEnabled = false,
  firebase,
  testIdentity,
  secureCookies = false,
  uploadLimits,
  rateLimits = DEFAULT_RATE_LIMITS,
  logger = createLogger(),
  readiness = { isDraining: () => false },
  schemaFetcher = createHttpSchemaFetcher(),
  publicApiBase,
  mcp: mcpConfig = DEFAULT_MCP_CONFIG,
  libraryUpsert = { concurrency: 1 },
  packLimits,
  shutdownSignal,
  revisions: revisionsDeps,
}: CmsDeps): Cms {
  // One gate for the process: only `concurrency` library imports apply at once (research R19).
  const upsertGate = createApplyGate({ size: libraryUpsert.concurrency, ...(libraryUpsert.waitMs === undefined ? {} : { waitMs: libraryUpsert.waitMs }) });
  // Every credential reads the allowlist through the directory, so a removed user is refused in one place (spec 037).
  const userDirectory = createUserDirectory(repos.users);
  const { findAllowlisted } = userDirectory;
  const session = sessionModule({
    repository: repos.sessions,
    provider: authProvider,
    findAllowlisted,
    listAllowlisted: userDirectory.listAllowlisted,
    reviewersEnabled,
    secureCookies,
    firebase,
  });
  // Order matters: a bearer header decides on its own, so session-only routes can refuse it.
  const strategies: AuthStrategy[] = [
    createBearerStrategy({ repository: repos.mcpTokens, findAllowlisted }),
    ...(testIdentity ? [createTestHeaderStrategy({ users: userDirectory, defaultEmail: testIdentity.defaultEmail })] : []),
    session.strategy,
  ];
  const auth = createAuthProvider(strategies);
  // The Claude connector (spec 025): OAuth in front of /api/mcp, bound to the MCP tokens a member pastes.
  const tokenVerifier = createTokenVerifier({ repository: repos.mcpTokens, findAllowlisted });
  const mcpOAuth = mcpOAuthModule({
    repository: repos.mcpOAuth,
    verifyMcpToken: tokenVerifier.verifyRaw,
    mcpTokenActive: tokenVerifier.isActive,
    publicApiBase,
  });
  // Git Issue #63: the audit log; its `record` port is given to the features whose actions it records, and its change
  // port (#118) to the REST mounts (`createAppWithCms`) and to the MCP registry, for every other write.
  const auditLog = auditLogModule({
    repository: repos.auditLog,
    logger,
    // #200: the read names the people among an entry's records; a removed person's row stays, so their id resolves.
    findPeople: async (ids) => (await repos.users.findByIds(ids)).map(({ id, email }) => ({ userId: id, email })),
  });
  const mcp = createMcpRegistry({
    // A raw MCP token, or an OAuth access token of the Claude connector standing for one (spec 025). Only this
    // resolver knows the delegated tokens: the REST bearer strategy above keeps refusing them.
    resolvePrincipal: createTokenPrincipalResolver({
      repository: repos.mcpTokens,
      findAllowlisted,
      delegated: { prefix: OAUTH_ACCESS_PREFIX, tokenIdOf: mcpOAuth.accessTokenOwner },
    }),
    logger,
    onWrite: toolChangeRecorder(auditLog.changes),
  });
  const sessionRouters = session.routers(auth);

  const publishing = publishingModule({
    repository: repos.publishing,
    contentItems: repos.contentItems,
    manifests: repos.manifests,
    languages: repos.languages,
  });
  const manifests = manifestsModule({
    repository: repos.manifests,
    engines: repos.engines,
    languages: repos.languages,
    contentItems: repos.contentItems,
    onDeleted: (deletedId, fallbackId) => repos.users.reassignAutoAddManifest(deletedId, fallbackId),
    onChange: (reason) => publishing.scheduleRebuild(reason),
    publicBaseUrl: publishing.publicBaseUrl,
  });
  const onChange = publishing.scheduleRebuild;
  // CLT-131: the game developer spec, read once here; a missing or broken document stops start-up.
  const developerSpec = loadDeveloperSpec();
  const previews = previewsModule({
    repository: repos.previews,
    contentItems: repos.contentItems,
    engines: repos.engines,
    languages: repos.languages,
    objects: repos.objects,
    // Git Issue #57: a game with the library as it is now. Both features are built below; the ports are only called once
    // they exist. They only read.
    drafts: {
      apps: async (langCode) => (await languageApps.build(langCode)).apps,
      contents: (engineSlug, langCode) => apps.service.playableContents(engineSlug, langCode),
      document: (contentId) => apps.service.currentDocument(contentId),
    },
    draftDocumentLimit: createDraftDocumentLimit(rateLimits),
  });
  // The REST routes and the MCP tools share these deps, so an engine change through either schedules the same rebuild.
  const enginesDeps: EnginesServiceDeps = {
    repository: repos.engines,
    onChange,
    // Spec 040: the apps feature is built below; the port is only called once it exists.
    gameplaySchemaOf: (engineSlug) => apps.service.engineSchema(engineSlug),
  };
  const engines = enginesModule(enginesDeps);
  const phonics = phonicsModule({
    repository: repos.phonics,
    languageExists: async (code) => (await repos.languages.findByCode(code)) !== undefined,
    objects: repos.objects,
    mediaLimits: { media: uploadLimits?.media, tempRoot: uploadLimits?.tempRoot },
    publicApiBase,
    // The apps feature is built below with phonics' projector; these ports are only called once both exist.
    references: { usages: (targets) => apps.references.usages(targets) },
    // Git Issue #83: a token's picture or recording is a library media draft; the library is built next.
    mediaDrafts: {
      propose: (target, file, by, note) => library.services.mediaDrafts.propose(target, file, by, note),
      forget: (assetId, soundId) => library.services.mediaDrafts.forget(assetId, soundId),
    },
    // Git Issue #39: a person's recording is the next version; a removed one keeps its versions.
    audioVersions: {
      upload: (slot, file, type, by, note) => library.services.audioVersions.upload(slot, file, type, by, note),
      adopt: (assetType, assetId) => library.services.audioVersions.adopt(assetType, assetId),
    },
  });
  const library = libraryModule({
    repository: repos.library,
    languageExists: async (code) => (await repos.languages.findByCode(code)) !== undefined,
    objects: repos.objects,
    mediaLimits: { media: uploadLimits?.media, tempRoot: uploadLimits?.tempRoot },
    // The apps feature is built next; the port is only called once it exists.
    references: {
      usages: (targets) => apps.references.usages(targets),
      targetApps: () => apps.references.targetApps(),
      appExists: (id) => apps.references.appExists(id),
    },
    sources: [{ types: ['grapheme', 'phoneme', 'word'], ...phonics.librarySource }],
    unitOfWork: repos.unitOfWork,
    registryWriter: repos.registryWriter,
    listLanguages: async () => (await repos.languages.findAll()).map(({ code, displayName, status }) => ({ code, displayName, status })),
    mediaDrafts: repos.mediaDrafts,
    audioVersions: repos.audioVersions,
    reviews: repos.reviews,
    draftTargets: phonics.draftTargets,
  });
  mcp.register(
    libraryTools({
      library: library.services,
      phonics: {
        ...phonics.services.phonics,
        removeGrapheme: phonics.services.media.deleteGrapheme,
        removeWord: phonics.services.media.deleteWord,
        removeSound: phonics.services.media.deleteSound,
        setSoundAudio: phonics.services.media.putSoundAudio,
        removeSoundAudio: phonics.services.media.deleteSoundAudio,
        setWordAudio: phonics.services.media.putWordAudio,
        removeWordAudio: phonics.services.media.deleteWordAudio,
        setGraphemeImage: phonics.services.media.putGraphemeImage,
        removeGraphemeImage: phonics.services.media.deleteGraphemeImage,
      },
      mediaLimits: { media: uploadLimits?.media, tempRoot: uploadLimits?.tempRoot },
      logger,
      listAssets: async (language) =>
        (await repos.library.listAssets(language))
          .filter((row) => row.retiredAt === null)
          .map((row) => ({ id: row.id, key: row.key, type: row.assetType as AssetType, languageCode: row.languageCode, contentFingerprint: row.contentFingerprint, audioFingerprint: row.audioFingerprint })),
      // The bulk write's ports: the unit of work, the one registry writer, and each repository's batch writes.
      upsert: {
        unitOfWork: repos.unitOfWork,
        gate: upsertGate,
        registry: repos.registryWriter,
        phonics: phonics.services.batch,
        syllables: repos.library.syllables,
        sentences: repos.library.sentences,
        uiTexts: repos.library.uiTexts,
        now: () => new Date(),
        generateId: randomUUID,
      },
      languageExists: async (code) => (await repos.languages.findByCode(code)) !== undefined,
      findAssetByKey: async (key) => registryAsset(await repos.library.findAssetByKey(key)),
      findAssetById: async (id) => {
        const row = await repos.library.findAsset(id);
        return row?.retiredAt === null ? registryAsset(row) : undefined;
      },
    }),
  );
  const apps = appsModule({
    repository: repos.apps,
    proposals: repos.schemaProposals,
    logger,
    fetchSchema: schemaFetcher,
    languageExists: async (code) => (await repos.languages.findByCode(code)) !== undefined,
    // Spec 040: only initialized engines can hold a gameplay data schema.
    engineExists: async (slug) => (await repos.engines.findBySlug(slug)) !== undefined,
    projectReferences: referenceProjector(phonics.projectReferences, library.projectReferences),
    // Git Issue #55: a language version's references, matched by library key; sounds through phonics' rows.
    matchReferences: matchReferencesByKey(repos.library, { ofGraphemes: (graphemeIds) => repos.phonics.listSounds(graphemeIds) }),
    publicApiBase,
  });
  // CLT-158: the gameplay data tools, on the services the REST routes use (PIN P9), with the read limit (PIN P2).
  mcp.register(
    appsTools({
      apps: apps.service,
      versions: apps.versions,
      maxResultBytes: mcpConfig.maxResultBytes ?? DEFAULT_MAX_RESULT_BYTES,
      maxDocumentBytes: APPS_DOCUMENT_MAX_BYTES,
    }),
  );
  // Git Issue #113: REST's admin-only /api/apps writes, for an edit token whose owner is an admin.
  mcp.register(appsAdminTools({ apps: apps.service, versions: apps.versions, maxDocumentBytes: APPS_DOCUMENT_MAX_BYTES }));
  const users = usersModule({
    repository: repos.users,
    reviewersEnabled,
    manifestExists: manifests.exists,
    languageExists: async (code) => (await repos.languages.findByCode(code)) !== undefined,
    defaultAutoAddManifest: manifests.allDevelopmentId,
    // A removed user's tokens and sessions are deleted, so nothing from before a removal comes back on a re-add.
    onRemoved: async (email) => {
      await repos.mcpTokens.deleteByOwner(email);
      await session.deleteSessionsOf(email);
    },
    deleteTokens: async (email) => {
      await repos.mcpTokens.deleteByOwner(email);
    },
    onCleanupFailed: (email, error) => {
      logger.warn('a removed or re-added user\'s, or a new reviewer\'s, old tokens and sessions were not deleted (they are refused)', {
        email,
        error: error instanceof Error ? error.message : String(error),
      });
    },
  });

  // The workflow that seeds a language from the English template: ordered steps, no triggers (src/workflows).
  const seedLanguage = new SeedLanguageFromTemplate({
    language: (code) => repos.languages.findByCode(code),
    words: phonics.templateWords,
    sentences: library.templateSentences,
  });
  // #121: manifests, per language lists of games with a pinned version of each part.
  const manifestSlots = (langCodes: readonly string[]) =>
    loadLanguageAppsInputs({ contentItems: repos.contentItems, engines: repos.engines, overrides: repos.languageAppOverrides }, langCodes);
  const gameManifests = createGameManifestsService({
    repository: repos.gameManifests,
    language: (code) => repos.languages.findByCode(code),
    slots: manifestSlots,
    // #122: promote writes the manifest's file here, for QA builds of the parent app; the root is checked at build time.
    qa: createQaLocation({
      objects: repos.contentObjects,
      ...(revisionsDeps?.qaRoot === undefined ? {} : { root: revisionsDeps.qaRoot }),
      language: (code) => repos.languages.findByCode(code),
      slots: manifestSlots,
      inQa: () => repos.gameManifests.findAll({ state: 'qa' }),
    }),
    logger,
    findItem: (id) => repos.contentItems.findById(id),
    // The language assets' batch check (built below; only called on a request): one library read per manifest read.
    checkApps: async (apps, code) => (await languageAssets.checkMany(apps, code)).map(({ status, message }) => ({ status, message })),
    // #122 with #63: each promote and move back, refused and failed ones included, is an audit entry. A Publish to
    // Production is not: the Publish records its own entry. The recorder never throws.
    onStateChange: async (change) => {
      if (change.action === 'publish') return;
      const { langCode, manifestId, version, actor } = change;
      await auditLog.recorder.record({
        kind: change.action === 'promote' ? 'promote' : 'demote',
        outcome: change.outcome,
        at: change.at,
        actor: { userId: actor.userId, email: actor.email },
        revision: null,
        rollbackOf: null,
        languages: [langCode],
        manifests: [{ langCode, manifestId, version }],
        reason: change.reason,
      });
    },
  });
  const languagesDeps: LanguagesServiceDeps = {
    repository: repos.languages,
    onCreated: async (code) => {
      await gameManifests.createLanguageManifest(code);
    },
    listLangContent: () => repos.contentItems.findAll({ kind: 'lang' }),
    countPhonics: phonics.countForLanguage,
    countLibrary: library.countForLanguage,
    countRecordings: library.countRecordings,
    countSnapshots: (code) => repos.library.snapshots.count(code),
    liveCounts: library.liveCounts,
    seedFromTemplate: (code) => seedLanguage.run(TEMPLATE_LANGUAGE, code),
    countAppContents: (code) => repos.apps.countByLanguage(code),
    onChange,
  };
  mcp.register(languagesTools(languagesDeps));
  // CLT-159: the game library's engine and slug tools.
  mcp.register(enginesTools(enginesDeps));

  // POC (CLT-129): game asset requirements, checked against the language library.
  const requirements = requirementsModule({
    library: { list: (query) => library.services.read.items(query) },
    // How many segments (FTM's stones) each word has, from phonics' own view of the library.
    wordSegments: async (code) =>
      new Map(
        (await phonics.librarySource.list(code)).flatMap(({ asset, detail }) =>
          detail.type === 'word' ? [[asset.id, detail.segments.length] as const] : [],
        ),
      ),
    languageExists: async (code) => (await repos.languages.findByCode(code)) !== undefined,
    engineExists: async (slug) => (await repos.engines.findBySlug(slug)) !== undefined,
    coreExists: async (engineSlug, coreSlug) =>
      (await repos.engines.findCores(engineSlug)).some((core) => core.slug === coreSlug),
    // Whether a rule's "used by" app exists (finding 2).
    appExists: (id) => apps.references.appExists(id),
    repository: repos.requirements,
  });

  // The spec 029 builder: the apps each language publishes, for Publish and for the asset sets.
  // #121 T018: the lists are the language manifests' games with their pinned versions (then the games not in them, as
  // removed); Publish, the preview, the asset sets, Home, the activity library and the requirements tools read them.
  const languageApps = createLanguageAppsBuilder({
    contentItems: repos.contentItems,
    engines: repos.engines,
    manifests: (codes) => gameManifests.publishedManifests(codes),
  });
  // CLT-159 and spec 086: the requirements read tools; the gaps tool adds the language's app entry for the game.
  mcp.register(requirementsTools(requirements, { appOf: async (code, appKey) => (await languageApps.build(code)).apps.find((app) => app.appKey === appKey) }));
  // Git Issue #113: REST's admin-only requirements writes, for an edit token whose owner is an admin.
  mcp.register(requirementsWriteTools(requirements));
  // Spec 035 (CLT-213): the changes of each language's apps. The REST routes and the MCP tools (spec 039, CLT-236)
  // share these deps, so both apply the same rules. #121 T022: each change is a change of the language manifest; #124:
  // and of nothing else (the old override rows are no longer kept in step: the previous image reads the manifests too).
  const languageAppsDeps: LanguageAppOverridesDeps = {
    builder: languageApps,
    languageExists: async (code) => (await repos.languages.findByCode(code)) !== undefined,
    manifest: { change: (code, by, edit) => gameManifests.changeLanguageEntries(code, by, edit) },
  };
  mcp.register(languageAppsTools(languageAppsDeps));
  // #121: the manifest read tools; writes stay on REST until #122.
  mcp.register(
    gameManifestsTools({
      service: gameManifests,
      personOf: async (email) => {
        const row = await repos.users.findByEmail(email);
        return row === undefined ? undefined : { userId: row.id, role: row.role, active: row.deactivatedAt === null };
      },
    }),
  );
  // CLT-130 (F25): each language's asset set and its visible apps' checks, from exactly what Publish ships.
  const languageAssets = languageAssetsModule({
    language: (code) => repos.languages.findByCode(code),
    apps: languageApps,
    // Each app's check reads the library the asset set opened for the language (review #3).
    checkApp: (scope, code, opened) => requirements.checkAssets(scope, code, opened),
    gameplayApp: async (engineSlug) => (await repos.apps.findAppByEngine(engineSlug))?.id,
    library: { open: (code) => library.services.read.open(code) },
  });
  // Git Issue #41 (F5): what still needs a recording in a language, for the route and the MCP tool. Read only.
  const recordingWorklist = createRecordingWorklistService({
    languageExists: async (code) => (await repos.languages.findByCode(code)) !== undefined,
    apps: languageApps,
    library: { open: (code) => library.services.read.open(code) },
    checkMany: (list, code, opened) => languageAssets.checkMany(list, code, opened),
  });
  mcp.register(recordingWorklistTools(recordingWorklist));
  // Git Issue #62 (F17): who reviews which assets by when; an answer sets the review states of #40.
  const reviewAssignments = reviewAssignmentsModule({
    repository: repos.reviewAssignments,
    unitOfWork: repos.unitOfWork,
    library: { services: library.services, listAssets: repos.library.listAssets, letters: phonics.librarySource.list },
    language: (code) => repos.languages.findByCode(code),
    assignable: async () => (await userDirectory.listAllowlisted()).filter((user) => hasRole(user, EDITOR_ROLES)).map(({ id, email }) => ({ id, email })),
    people: async (ids) => (await repos.users.findByIds(ids)).map((user) => ({ id: user.id, email: user.email, canReview: user.deactivatedAt === null && hasRole(user, EDITOR_ROLES) })),
  });
  if (reviewersEnabled) mcp.register(reviewAssignmentsTools(reviewAssignments.service));

  // The REST routes and the MCP tools share these deps (CLT-159), so a notes edit through either schedules the same
  // manifest check and rebuild.
  const contentItemsDeps: ContentItemsModuleDeps = {
    repository: repos.contentItems,
    engines: repos.engines,
    languages: repos.languages,
    // Spec 035 (CLT-213): deletes keep what the live and the last 10 revisions use.
    packReferences: createRevisionPackReferences(repos.revisions, revisionsDeps?.now ?? (() => new Date())),
    // Git Issue #58: which Publish shipped a version, and what the library was then. People as user ids.
    provenance: createContentItemProvenance({
      repository: repos.contentItems,
      shippedIn: createShippedVersionReader(repos.revisions),
      audioFingerprints: async (snapshotId) => new Map((await library.services.snapshots.get(snapshotId, false)).items.map((item) => [item.key, item.audioFingerprint])),
      userIdOf: async (email) => (await repos.users.findByEmail(email))?.id,
    }),
    // #121: a version a manifest pins is never deleted, forced or not, nor superseded.
    pinnedBy: (ids) => gameManifests.pinnedBy(ids),
    pendingDeletions: repos.pendingPackDeletions,
    objects: repos.objects,
    contentObjects: repos.contentObjects,
    packLimits,
    shutdownSignal,
    logger,
    claims: repos.uploadClaims,
    createPreview: previews.create,
    // POC (CLT-129): an engine or book ZIP's asset-requirements.json, read before the ZIP is stored and saved once the
    // upload is recorded, as a version waiting for an admin. The upload's answer says what became of it.
    readPackage: async (pkg) => {
      const save = await requirements.openPackage(pkg);
      return async () => {
        const outcome = await save();
        if (outcome.outcome === 'invalid' || outcome.outcome === 'error') {
          logger.warn('asset-requirements.json in an upload was not used', { outcome: outcome.outcome, message: outcome.message });
        }
        return outcome;
      };
    },
    // Git Issue #119: an engine ZIP's content-schema.json, read at the same moment and kept once the upload is recorded,
    // as the linked app's proposal; an admin saves it as a version. The upload's answer says what became of it.
    readSchema: async (pkg) => {
      const keep = await apps.openPackage({ engineSlug: pkg.engineSlug, itemId: pkg.itemId, zipPath: pkg.zipPath, uploadedBy: pkg.uploadedBy });
      return async () => {
        const outcome = await keep();
        if (outcome.outcome === 'invalid' || outcome.outcome === 'error') {
          logger.warn('content-schema.json in an upload was not used', { outcome: outcome.outcome, message: outcome.message });
        }
        return outcome;
      };
    },
    languageExists: async (code) => (await repos.languages.findByCode(code)) !== undefined,
    uploadLimits,
    // Content moving between channels changes what the all-development manifest lists. Uploads no longer call it
    // (spec 028, AC12): promote, demote, version notes and superseded clean-up do.
    onChange: async (reason) => {
      await manifests.reconcileAllDevelopment();
      await publishing.scheduleRebuild(reason);
    },
  };
  // CLT-159: the game library's inventory tools; `newest` comes from the one live-version rule (spec 029, CLT-206).
  mcp.register(contentItemsTools({ ...contentItemsDeps, pickLiveVersion }));
  // CLT-131: the game developer spec, for every token.
  mcp.register(developerSpecTools(developerSpec));
  // The v2 publish routes and the publish status tool (spec 085) share these deps; one validator compiles the schemas once.
  const revisionsServiceDeps: RevisionsServiceDeps = {
    repository: repos.revisions,
    packVersion: async (id) => (await repos.contentItems.findById(id))?.version ?? null,
    languages: repos.languages,
    contentObjects: repos.contentObjects,
    bucket: revisionsDeps?.contentTarget ?? 'memory',
    purger: revisionsDeps?.purger ?? createNoopCdnPurger(),
    now: revisionsDeps?.now ?? (() => new Date()),
    shutdownSignal,
    logger,
    // #122: the manifests a recorded publish wrote move to Production.
    onPublished: ({ manifests, by }) => gameManifests.markPublished(manifests, by),
    loadSnapshot: createV2SnapshotLoader({
      languages: repos.languages,
      apps: languageApps,
      // CLT-130: each published language file lists its asset set (it informs only, never blocks).
      assets: { forList: languageAssets.forList, logger },
    }),
    validator: createV2Validator(),
    // Git Issue #58: which snapshot of the library a published language was made from, and its review states then.
    recordProvenance: (code, keys, by) => library.services.provenance.record(code, keys, by),
    unitOfWork: repos.unitOfWork,
    audit: auditLog.recorder,
  };
  // One service on the routes' deps for the reads outside the routes: the publish status tool and the Home summary.
  const revisionsService = createRevisionsService(revisionsServiceDeps);
  // Spec 085 (issue #85): the publish status, read-only; Publish and rollback stay session-only REST routes.
  mcp.register(
    revisionsTools({
      service: revisionsService,
      personOf: async (email) => {
        const row = await repos.users.findByEmail(email);
        return row === undefined ? undefined : { userId: row.id, role: row.role, active: row.deactivatedAt === null };
      },
      languageExists: async (code) => (await repos.languages.findByCode(code)) !== undefined,
    }),
  );

  const mounts: Mount[] = [
    {
      path: '/health',
      access: 'public',
      router: healthModule({
        checks: { objectStore: () => repos.objects.exists('health/probe'), ...readiness.checks },
        isDraining: readiness.isDraining,
        logger,
      }),
    },
    { path: '/api/me', access: 'public', router: sessionRouters.me },
    { path: '/api/session', access: 'public', router: sessionRouters.session },
    { path: '/api/users', access: 'session', router: users },
    { path: '/api/engines', access: 'signed-in', router: engines.engines },
    { path: '/api/engine-slugs', access: 'signed-in', router: engines.engineSlugs },
    { path: '/api/core-slugs', access: 'signed-in', router: engines.coreSlugs },
    {
      path: '/api/languages',
      access: 'signed-in',
      router: languagesModule(languagesDeps),
    },
    // CLT-130: GET /api/languages/{code}/assets, next to the languages feature's own routes.
    { path: '/api/languages', access: 'signed-in', router: languageAssets.router },
    // Git Issue #41: GET /api/languages/{code}/worklist.
    { path: '/api/languages', access: 'signed-in', router: recordingWorklistModule(recordingWorklist) },
    // Spec 035 (CLT-213): a language's app list and its overrides; editors change, anyone signed in reads.
    {
      path: '/api/languages',
      access: 'signed-in',
      router: languageAppsModule(languageAppsDeps),
    },
    // Git Issue #57: POST /api/languages/{code}/apps/{appKey}/previews, a game with the library as it is now.
    { path: '/api/languages', access: 'signed-in', router: previews.drafts },
    // #121: manifests, each language's list of games with a pinned version of each part; editors change.
    { path: '/api/game-manifests', access: 'signed-in', router: gameManifestsModule(gameManifests) },
    // Git Issue #65 (F15): groups and the manifest each gets per language. Staff read, signed-in editors change; nothing
    // published reads them.
    {
      path: '/api/groups',
      access: 'signed-in',
      router: groupsModule({
        repository: repos.groups,
        manifests: async (ids) => (await repos.gameManifests.findAll()).filter(({ id }) => ids.includes(id)),
      }),
    },
    // Git Issue #62 (F17): review assignments. Staff read, editors assign, the assigned person answers. Off, with the rest
    // of the review flow, until REVIEWERS_ENABLED.
    { path: '/api/review-assignments', access: 'signed-in', router: reviewAssignments.router, enabled: reviewersEnabled },
    { path: '/api/content-items', access: 'signed-in', router: contentItemsModule(contentItemsDeps) },
    // CLT-132 (F6): the uploads as a three-tier tree, with each engine's and language tier's detail. Reads only, every
    // signed-in role; the page's changes go through the existing editor-only routes.
    {
      path: '/api/activity-library',
      access: 'signed-in',
      router: activityLibraryModule({
        engines: repos.engines,
        contentItems: repos.contentItems,
        languageNames: async () => new Map((await repos.languages.findAll()).map((language) => [language.code, language.displayName])),
        requirementsOf: async (scope) => {
          try {
            const list = await requirements.get(scope);
            return { source: list.source, revision: list.revision, ruleCount: list.rules.length };
          } catch (error: unknown) {
            if (error instanceof NotFoundError) return null;
            throw error;
          }
        },
        appOf: async (code, appKey) => (await languageApps.build(code)).apps.find((app) => app.appKey === appKey),
        checkApp: (app, code) => languageAssets.checkOne(app, code),
      }),
    },
    // Issue #111 (F24): the Home page's summary, one read for every signed-in role, from the services each page reads.
    {
      path: '/api/home',
      access: 'signed-in',
      router: homeModule({
        languages: async () => (await repos.languages.findAll()).map(({ code, displayName, status }) => ({ code, displayName, status })),
        librarySummary: (code) => library.services.read.summary(code),
        uiTextAudit: () => library.services.uiTexts.audit(),
        appLists: (codes) => languageApps.buildAll(codes),
        checks: (list) => languageAssets.forList(list),
        // The publish status and the preview as GET /live and GET /preview give them. The live files are read with their
        // stored JSON (`get(number, true)`, the admin-only `include=json` path on REST); only each language's app count
        // is answered from them, never the JSON.
        publishStatus: () => revisionsService.status(),
        preview: () => revisionsService.preview(),
        logger,
        revisionFiles: async (number) => (await revisionsService.get(number, true)).files,
      }),
    },
    // Git Issue #61 (F18): the one mount opened to the reviewer roles; session only, reads only.
    {
      path: '/api/review',
      access: 'session',
      reviewers: true,
      router: reviewModule({
        languagesOf: async (email) => (await findAllowlisted(email))?.reviewLanguages ?? [],
        languages: async () => (await repos.languages.findAll()).map(({ code, displayName }) => ({ code, displayName })),
        assetPage: ({ language, type, limit, offset }) => library.services.read.items({ language, type, limit, offset, sort: 'text' }),
        project: referenceProjector(phonics.projectReferences, library.projectReferences),
        isActive: async (code) => (await repos.languages.findByCode(code))?.status === 'active',
        // The files the live revision wrote, as Home reads them: what the public address serves, not today's manifest.
        liveLanguageFile: async (code) => {
          const { live } = await revisionsService.status();
          if (live === null) return undefined;
          return (await revisionsService.get(live.number, true)).files.find(({ path }) => path === languagePath(code))?.json;
        },
        packVersion: revisionsServiceDeps.packVersion,
        publicApiBase,
      }),
    },
    { path: '/api/manifests', access: 'signed-in', router: manifests.router },
    { path: '/api/graphemes', access: 'signed-in', router: phonics.graphemes },
    { path: '/api/phonemes', access: 'signed-in', router: phonics.phonemes },
    { path: '/api/words', access: 'signed-in', router: phonics.words },
    { path: '/api/library', access: 'signed-in', router: library.library },
    { path: '/api/syllables', access: 'signed-in', router: library.syllables },
    { path: '/api/sentences', access: 'signed-in', router: library.sentences },
    // Git Issue #43: the parent app's UI text, in the language library.
    { path: '/api/ui-texts', access: 'signed-in', router: library.uiTexts },
    // POC (CLT-129): game asset requirements, checked against the language library.
    {
      path: '/api/requirements',
      access: 'signed-in',
      router: requirements.router,
    },
    { path: '/api/mcp-tokens', access: 'session', router: mcpTokensModule({ repository: repos.mcpTokens }) },
    // MCP clients (spec 021): token only, behind its own body limit, stateless JSON-RPC.
    {
      path: '/api/mcp',
      access: 'token',
      router: mcpRouter({ registry: mcp, config: mcpConfig, logger }),
      jsonLimit: MCP_JSON_LIMIT,
      // The request bucket runs before the 8 MB parser (it needs only the guard's context); the write bucket needs the body.
      beforeBody: [mcpRequestLimiter({ config: mcpConfig, logger })],
      jsonInflate: false,
      enabled: mcpConfig.enabled,
      // A tool's input is checked for NUL by the registry, which answers it as a tool error (Git Issue #149).
      nulCheck: false,
    },
    // The Claude connector (spec 025): discovery documents at their RFC paths, and the OAuth endpoints. Off with MCP.
    // They answer in RFC shapes, so the OAuth schemas refuse NUL themselves; the documents read no input (Git Issue #149).
    { path: '/.well-known/oauth-protected-resource', access: 'public', router: mcpOAuth.protectedResource, cacheControl: 'no-store', enabled: mcpConfig.enabled, nulCheck: false },
    { path: '/.well-known/oauth-authorization-server', access: 'public', router: mcpOAuth.authorizationServer, cacheControl: 'no-store', enabled: mcpConfig.enabled, nulCheck: false },
    { path: '/api/oauth', access: 'public', router: mcpOAuth.oauth, enabled: mcpConfig.enabled, nulCheck: false },
    { path: '/api/apps', access: 'signed-in', router: apps.apps, jsonLimit: APPS_JSON_LIMIT },
    // Public: launched apps fetch their content from their own origin, without the CMS session (spec 010).
    { path: PUBLIC_CONTENTS_PATH, access: 'public', router: apps.publicContents, anyOrigin: true },
    // Public: games play CMS audio picked into their contents, from their own origin, without the session (spec 011).
    // Files are replaced in place: every response, errors included, is revalidated (ETag → 304).
    {
      path: PUBLIC_GRAPHEME_AUDIO_PATH,
      access: 'public',
      router: phonics.publicGraphemeAudio,
      anyOrigin: true,
      cacheControl: 'no-cache',
    },
    { path: PUBLIC_WORD_AUDIO_PATH, access: 'public', router: phonics.publicWordAudio, anyOrigin: true, cacheControl: 'no-cache' },
    // Git Issue #114: syllable and sentence recordings picked into gameplay data, served like a word's.
    { path: PUBLIC_SYLLABLE_AUDIO_PATH, access: 'public', router: library.publicSyllableAudio, anyOrigin: true, cacheControl: 'no-cache' },
    { path: PUBLIC_SENTENCE_AUDIO_PATH, access: 'public', router: library.publicSentenceAudio, anyOrigin: true, cacheControl: 'no-cache' },
    { path: '/api/publishing', access: 'signed-in', router: publishing.router },
    // v2 publish (spec 032) and rollback (spec 036): session-only and editor-only on the route; the reads (live,
    // preview, history, one revision) are for anyone signed in.
    {
      path: '/api/revisions',
      access: 'signed-in',
      router: revisionsModule(revisionsServiceDeps),
    },
    // Git Issue #63: the audit log, read only, for admins (the role check is on the route); a signed-in person only,
    // so a bearer token is refused (decided 2026-12-19).
    { path: '/api/audit-log', access: 'session', router: auditLog.router },
    // Public: the unguessable token is the capability, and sandboxed previews cannot send the session.
    { path: '/api/previews', access: 'public', router: previews.router },
    // Public (CLT-131): the game developer spec, for anyone, revalidated on every read so a deploy shows at once.
    {
      path: DEVELOPER_SPEC_PATH,
      access: 'public',
      router: developerSpecModule({ spec: developerSpec, publicApiBase }),
      anyOrigin: true,
      cacheControl: 'no-cache',
    },
  ];
  return {
    mounts,
    auth,
    mcp,
    sessionRenewal: session.renewal,
    usersById: userDirectory.usersById,
    changes: auditLog.changes,
  };
}

/**
 * The challenge a refused MCP request carries (RFC 6750), naming the protected resource metadata (RFC 9728) so OAuth
 * clients such as Claude's custom connectors find the authorization server (spec 025).
 */
export const mcpWwwAuthenticate = (base: string): string => `Bearer realm="cl-cms-mcp", resource_metadata="${resourceMetadataUrl(base)}"`;

/** `access: 'token'`: only a valid MCP token passes; the tool context goes to `res.locals` for the router. */
const requireToken = (mcp: McpRegistry, publicApiBase: string | undefined, refusals: RefusalLimiter | undefined): RequestHandler => async (req, res, next) => {
  const publicBase = publicBaseOf(req, publicApiBase);
  const ctx = await mcp.authenticate(headersOf(req), { publicBase });
  if (!ctx) {
    // /api/mcp skips the general per-IP limit (T008), so refused requests are counted per IP here. They are checked
    // after the lookup, not before: Claude's members share Anthropic's addresses, and blocking an address before the
    // lookup would lock out valid tokens because of someone else's revoked one (research R12).
    refusals?.check(req, res);
    refusals?.record(req);
    res.setHeader('WWW-Authenticate', mcpWwwAuthenticate(publicBase));
    throw new UnauthorizedError();
  }
  setMcpContext(res, ctx);
  next();
};

const guardsFor = (
  { access, reviewers = false }: { access: Access; reviewers: boolean | undefined },
  auth: AuthProvider,
  mcp: McpRegistry,
  publicApiBase: string | undefined,
  refusals: RefusalLimiter | undefined,
  trustedOrigin: RequestHandler,
): RequestHandler[] => {
  if (access === 'public') return [];
  if (access === 'token') return [requireToken(mcp, publicApiBase, refusals)];
  const signedIn = requireAuth(auth);
  // Spec 068: a change made with the session cookie must come from a trusted origin.
  const staffOnly = reviewers ? [] : [requireStaff()];
  return [signedIn, ...staffOnly, trustedOrigin, ...(access === 'session' ? [requireSession()] : [])];
};

/**
 * Start-up work that must finish before serving: the protected all-development manifest exists
 * and lists exactly the tiles with something in development (FR-025); the apps' start-up sync (spec 017: orphan
 * sweep, legacy schema import and activation, adoption of the previous release's writes; it never fails the
 * start-up); and, in the test deployment only (`seedTestAllowlist`), the M23 test admins are on the allowlist.
 */
export async function startCms({
  repositories: repos,
  seedTestAllowlist = false,
  publicApiBase,
  logger = createLogger(),
}: Pick<AppDeps, 'repositories' | 'publicApiBase' | 'logger'> & { seedTestAllowlist?: boolean }): Promise<void> {
  if (seedTestAllowlist) await ensureTestAllowlist(repos.users);
  // #121: every language has its language manifest before anything is served (the change-over at the first start).
  await ensureLanguageManifests({
    repository: repos.gameManifests,
    languages: () => repos.languages.findAll(),
    slots: (langCodes) =>
      loadLanguageAppsInputs({ contentItems: repos.contentItems, engines: repos.engines, overrides: repos.languageAppOverrides }, langCodes),
    logger,
  });
  await manifestsModule({
    repository: repos.manifests,
    engines: repos.engines,
    languages: repos.languages,
    contentItems: repos.contentItems,
  }).reconcileAllDevelopment();
  await startUpSync({
    repository: repos.apps,
    projectReferences: referenceProjector(phonicsReferenceProjector(repos.phonics), libraryReferenceProjector(repos.library)),
    publicApiBase,
    logger,
  });
}

export function createApp(deps: AppDeps): Express {
  return createAppWithCms(deps).app;
}

/** `createApp`, also returning the composition (`cms.mcp` for tests that call tools without HTTP). */
export function createAppWithCms(deps: AppDeps, extra: { extraMounts?: Mount[] } = {}): { app: Express; cms: Cms } {
  const { cors, trustProxy = 0, hsts = false } = deps;
  const logger = deps.logger ?? createLogger();
  const cms = buildCms({ ...deps, logger });
  const { auth, mcp } = cms;
  // Extra mounts are for tests (a probe router behind a guard); `cms.mounts` stays what the server serves.
  const mounts = [...cms.mounts, ...(extra.extraMounts ?? [])];
  const app = express();

  app.disable('x-powered-by');
  app.use(requestLogger(logger));
  // While draining, finish this response and let the client reconnect elsewhere.
  const isDraining = deps.readiness?.isDraining ?? (() => false);
  app.use((_req, res, next) => {
    if (isDraining()) res.setHeader('Connection', 'close');
    next();
  });
  app.set('trust proxy', trustProxy);
  app.use(securityHeaders({ hsts }));
  const cached = mounts.flatMap(({ path, cacheControl }) => (cacheControl === undefined ? [] : [{ path, cacheControl }]));
  const anyOriginPaths = mounts.filter((mount) => mount.anyOrigin === true).map((mount) => mount.path);
  app.use((req, res, next) => {
    const mount = cached.find(({ path }) => isUnder(req.path, path));
    if (mount) res.setHeader('Cache-Control', mount.cacheControl);
    // Everything else under /api may depend on the session: no shared cache (CDN, Firebase Hosting) may keep it.
    // Routes that set their own header (downloads, previews) replace this default.
    else if (isUnder(req.path, '/api') && !anyOriginPaths.some((path) => isUnder(req.path, path))) {
      res.setHeader('Cache-Control', 'private, no-store');
    }
    next();
  });
  app.use(
    createCors({
      ...cors,
      allowTestHeader: deps.testIdentity !== undefined,
      anyOriginPaths,
    }),
  );
  // Mounts with their own limit parse their bodies after their guards (see Mount.jsonLimit). Routing ignores case,
  // so this match does too: `/API/Apps` reaches the same mount and must skip the global parser as well.
  const ownLimitPaths = mounts
    .filter((mount) => mount.jsonLimit !== undefined)
    .map((mount) => mount.path.toLowerCase());
  const json = express.json({ limit: DEFAULT_JSON_LIMIT });
  app.use((req, res, next) => {
    const path = req.path.toLowerCase();
    if (ownLimitPaths.some((own) => path === own || path.startsWith(`${own}/`))) {
      next();
      return;
    }
    json(req, res, next);
  });
  const rateLimits = deps.rateLimits ?? DEFAULT_RATE_LIMITS;
  mountRateLimits(app, rateLimits);
  // Refused token requests, per IP, sized like the general limit (spec 025, research R12).
  const refusals = rateLimits.enabled
    ? createRefusalLimiter({ max: rateLimits.max, windowMs: rateLimits.windowMs ?? 60_000, ...(rateLimits.now ? { now: rateLimits.now } : {}) })
    : undefined;

  const trustedOrigin = requireTrustedOrigin({ cors, publicApiBase: deps.publicApiBase });
  // Sessions are renewed on use (spec 070): any API request that is a session request, before its mount's guards.
  // A bearer or test-header request is not one (those strategies decide first), and sign-in/out set their own cookie.
  // Public mounts never renew (Git Issue #70 review): their responses may be any-origin and cached, and must not carry a
  // Set-Cookie. `/api/me`, which the web app reads on load, is the one public mount that does.
  const noRenewalPaths = mounts.filter((mount) => mount.access === 'public' && mount.path !== '/api/me').map((mount) => mount.path);
  app.use(async (req, res, next) => {
    const sessionRequest =
      isUnder(req.path, '/api') &&
      !noRenewalPaths.some((path) => isUnder(req.path, path)) &&
      req.header('authorization') === undefined &&
      (deps.testIdentity === undefined || req.header(MOCK_USER_HEADER) === undefined);
    if (sessionRequest) await cms.sessionRenewal(req, res, next);
    else next();
  });
  // Text input that holds U+0000 is refused after a mount's guards and body parser, before its router (Git Issue #149).
  const nulGuard = refuseNul();
  for (const { path, access, reviewers, router, jsonLimit, jsonInflate, beforeBody = [], enabled = true, nulCheck = true } of mounts) {
    if (!enabled) {
      app.use(path, (req, _res, next) => {
        // The path as an unknown path names it: inside a mount `req.path` is "/" for the mount itself (Git Issue #200).
        next(new NotFoundError(`Route ${req.method} ${req.originalUrl.split('?')[0] ?? ''} not found`));
      });
      continue;
    }
    const bodyParser = jsonLimit === undefined ? [] : [express.json({ limit: jsonLimit, ...(jsonInflate === undefined ? {} : { inflate: jsonInflate }) })];
    const textCheck = nulCheck ? [nulGuard] : [];
    // After the guards (it needs the caller), before the body: a change answered 2xx is recorded before its answer (#118).
    const changeLog = recordsChanges(access) ? [recordChanges({ changes: cms.changes, mountPath: path })] : [];
    app.use(path, ...guardsFor({ access, reviewers }, auth, mcp, deps.publicApiBase, refusals, trustedOrigin), ...changeLog, ...beforeBody, ...bodyParser, ...textCheck, router);
  }

  app.use(notFoundHandler);
  app.use(errorHandler);

  return { app, cms };
}
