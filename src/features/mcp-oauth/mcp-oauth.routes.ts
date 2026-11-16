import express, { Router, type Request, type Response } from 'express';
import type { AuthorizationRequest, McpOAuthService } from './mcp-oauth.service';
import { pageCsp, renderAuthorizePage, renderErrorPage } from './mcp-oauth.page';
import type { OAuthEndpoints } from './mcp-oauth.types';
import { authorizeFormSchema, authorizeParamsSchema, parseRegistration, parseRevokeRequest, parseTokenRequest, type AuthorizeParams } from './mcp-oauth.validation';

/** Small form bodies only: the token endpoint and the authorize form carry a few short fields. */
const form = express.urlencoded({ extended: false, limit: '16kb', parameterLimit: 32 });

const MALFORMED = 'This sign-in request is malformed. Close this window and connect again from the application.';

/** Sends an HTML page with its own CSP (the API's default CSP allows nothing, not even the page's styles). */
const sendPage = (res: Response, status: number, html: string, redirectUri?: string): void => {
  res.setHeader('Content-Security-Policy', pageCsp(redirectUri));
  res.status(status).type('html').send(html);
};

/**
 * Mounted at `/api/oauth` (spec 025): Dynamic Client Registration, the authorize page where a member pastes an MCP
 * token, the token endpoint and revocation. OAuth errors are `OAuthError`s (the central handler answers them in the
 * OAuth shape); the authorize page answers in HTML.
 */
export function createMcpOAuthRouter(service: McpOAuthService, endpointsOf: (req: Request) => OAuthEndpoints): Router {
  const router = Router();

  router.post('/register', async (req, res) => {
    const client = await service.register(parseRegistration(req.body));
    res.setHeader('Cache-Control', 'no-store');
    res.status(201).json(client);
  });

  /** Validates the request: an error page or an error redirect, else the callback with the checked request. */
  const decide = async (req: Request, res: Response, params: AuthorizeParams, onOk: (request: AuthorizationRequest) => Promise<void>): Promise<void> => {
    const check = await service.checkAuthorization(params, endpointsOf(req));
    if (check.kind === 'invalid') sendPage(res, 400, renderErrorPage(check.message));
    else if (check.kind === 'redirect') res.redirect(302, check.location);
    else await onOk(check.request);
  };

  router.get('/authorize', async (req, res) => {
    const parsed = authorizeParamsSchema.safeParse(req.query);
    if (!parsed.success) {
      sendPage(res, 400, renderErrorPage(MALFORMED));
      return;
    }
    await decide(req, res, parsed.data, (request) => {
      sendPage(res, 200, renderAuthorizePage(request, parsed.data), request.redirectUri);
      return Promise.resolve();
    });
  });

  router.post('/authorize', form, async (req, res) => {
    const parsed = authorizeFormSchema.safeParse(req.body);
    if (!parsed.success) {
      sendPage(res, 400, renderErrorPage(MALFORMED));
      return;
    }
    const { mcp_token: token, decision, ...params } = parsed.data;
    await decide(req, res, params, async (request) => {
      const endpoints = endpointsOf(req);
      if (decision === 'deny') {
        res.redirect(303, service.deny(request, endpoints));
        return;
      }
      const outcome = await service.approve(request, token ?? '', endpoints);
      if (outcome.kind === 'redirect') {
        res.redirect(303, outcome.location);
        return;
      }
      const message = "That token isn't valid. Check that you copied all of it, or create a new one on the MCP & developer tools page.";
      sendPage(res, 400, renderAuthorizePage(request, params, message), request.redirectUri);
    });
  });

  router.post('/token', form, async (req, res) => {
    const tokens = await service.token(parseTokenRequest(req.body), endpointsOf(req));
    res.setHeader('Cache-Control', 'no-store');
    res.setHeader('Pragma', 'no-cache');
    res.json(tokens);
  });

  router.post('/revoke', form, async (req, res) => {
    await service.revoke(parseRevokeRequest(req.body));
    res.json({});
  });

  return router;
}
