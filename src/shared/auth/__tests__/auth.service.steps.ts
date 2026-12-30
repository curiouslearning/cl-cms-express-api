import express, { type RequestHandler } from 'express';
import { autoBindSteps, loadFeature, type StepDefinitions } from 'jest-cucumber';
import type { Response } from 'supertest';
import { featurePath } from '@test/support/test-app';
import { withTestServer } from '@test/support/test-server';
import { errorHandler, type ErrorBody } from '@/shared/http/error-handler';
import {
  createAuthProvider,
  requireAuth,
  requireSession,
  requireStaff,
  type AuthStrategy,
  type Credential,
  type CurrentUser,
  type Role,
} from '../auth';

const ROLE_WORDS: Record<string, Role> = {
  'a user': 'user',
  'an admin': 'admin',
  'a contributor': 'contributor',
  'an asset reviewer': 'asset-reviewer',
  'a game reviewer': 'game-reviewer',
};
const CREDENTIAL_WORDS: Record<string, Credential> = { 'a session': 'session', 'a bearer token': 'bearer' };

const steps: StepDefinitions = ({ given, when, then }) => {
  let strategies: AuthStrategy[];
  let resolved: CurrentUser | null;
  let response: Response | undefined;

  beforeEach(() => {
    strategies = [];
    resolved = null;
    response = undefined;
  });

  const last = (): Response => {
    if (!response) throw new Error('No request has been sent yet');
    return response;
  };

  const call = async (...then: RequestHandler[]): Promise<void> => {
    const app = express();
    const guards = [requireAuth(createAuthProvider(strategies)), ...then];
    app.get('/protected', ...guards, (_req, res) => {
      res.json({ ok: true });
    });
    app.use(errorHandler);
    response = await withTestServer(app, (agent) => agent.get('/protected'));
  };

  given('a strategy that does not recognise the request', () => {
    strategies.push(() => Promise.resolve({ kind: 'skip' }));
  });

  given('a strategy that rejects the credential', () => {
    strategies.push(() => Promise.resolve({ kind: 'deny' }));
  });

  given(
    /^a strategy that recognises "(.*)" as (a user|an admin|a contributor|an asset reviewer|a game reviewer) over (a session|a bearer token)$/,
    (email: string, roleWord: string, credentialWord: string) => {
      const role = ROLE_WORDS[roleWord];
      const credential = CREDENTIAL_WORDS[credentialWord];
      if (!role || !credential) throw new Error(`Unknown phrase ${roleWord} / ${credentialWord}`);
      strategies.push(() => Promise.resolve({ kind: 'user', user: { id: 'c2000000-0000-4000-8000-000000000001', email, role, credential } }));
    },
  );

  when('the caller is resolved', async () => {
    resolved = await createAuthProvider(strategies).authenticate({ get: () => undefined });
  });

  when('a protected route is called', async () => {
    await call();
  });

  when('a session-only route is called', async () => {
    await call(requireSession());
  });

  when('a staff-only route is called', async () => {
    await call(requireStaff());
  });

  then(/^the caller should be "(.*)" with role "(.*)" over a "(.*)"$/, (email: string, role: string, credential: string) => {
    expect(resolved).toEqual({ id: 'c2000000-0000-4000-8000-000000000001', email, role, credential });
  });

  then(/^the response status should be (\d+)$/, (status: string) => {
    expect(last().status).toBe(Number(status));
  });

  then(/^the error message should mention "(.*)"$/, (text: string) => {
    expect((last().body as ErrorBody).error.message).toContain(text);
  });
};

autoBindSteps([loadFeature(featurePath(__dirname, 'auth.service.feature'))], [steps]);
