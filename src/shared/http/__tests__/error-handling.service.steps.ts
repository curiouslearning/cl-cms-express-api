import { gzipSync } from 'node:zlib';
import express from 'express';
import { defineFeature, loadFeature, type DefineStepFunction } from 'jest-cucumber';
import type { Response } from 'supertest';
import { createTestContext, featurePath, type TestContext } from '@test/support/test-app';
import { request, withTestServer } from '@test/support/test-server';
import { ConflictError, OAuthError } from '../errors';
import { errorHandler, type ErrorBody } from '../error-handler';

const feature = loadFeature(featurePath(__dirname, 'error-handling.service.feature'));

defineFeature(feature, (test) => {
  let ctx: TestContext;
  let response: Response;

  beforeEach(async () => {
    ctx = createTestContext();
    await ctx.ready;
  });

  afterEach(async () => {
    await ctx.dispose();
  });

  const expectStatusAndCode = (then: DefineStepFunction, and: DefineStepFunction): void => {
    then(/^the response status should be (\d+)$/, (status: string) => {
      expect(response.status).toBe(Number(status));
    });
    and(/^the error code should be "(.*)"$/, (code: string) => {
      expect((response.body as ErrorBody).error.code).toBe(code);
    });
  };

  test('Requesting an unknown route', ({ when, then, and }) => {
    when(/^I send a GET request to "(.*)"$/, async (url: string) => {
      response = await request(ctx.server).get(url);
    });
    expectStatusAndCode(then, and);
  });

  test('Sending malformed JSON', ({ when, then, and }) => {
    when(/^I POST the raw body "(.*)" to "(.*)"$/, async (body: string, url: string) => {
      response = await request(ctx.server).post(url).set('Content-Type', 'application/json').send(body);
    });
    expectStatusAndCode(then, and);
  });

  test('A body over 100 kB is rejected with 413 in the error envelope', ({ when, then, and }) => {
    when(/^I POST a JSON body of (\d+) kB to "(.*)"$/, async (kb: string, url: string) => {
      const body = JSON.stringify({ name: 'x'.repeat(Number(kb) * 1024), email: 'big@example.org' });
      response = await request(ctx.server).post(url).set('Content-Type', 'application/json').send(body);
    });
    expectStatusAndCode(then, and);
  });

  test('An unsupported charset is rejected with 415', ({ when, then, and }) => {
    when(
      /^I POST the raw body "(.*)" to "(.*)" with content type "(.*)"$/,
      async (body: string, url: string, type: string) => {
        response = await request(ctx.server).post(url).set('Content-Type', type).send(body);
      },
    );
    expectStatusAndCode(then, and);
  });

  const postGzip = async (payload: Buffer): Promise<void> => {
    response = await request(ctx.server)
      .post('/api/session')
      .set('Content-Type', 'application/json')
      .set('Content-Encoding', 'gzip')
      .send(payload);
  };

  test('A corrupt gzip body is rejected with 400, not 500', ({ when, then, and }) => {
    when(/^I POST a corrupt gzip body to "(.*)"$/, async () => {
      await postGzip(Buffer.from('this is not gzip data at all'));
    });
    expectStatusAndCode(then, and);
  });

  test('A gzip body followed by trailing garbage is rejected with 400', ({ when, then, and }) => {
    when(/^I POST a gzip body followed by trailing bytes to "(.*)"$/, async () => {
      await postGzip(Buffer.concat([gzipSync(Buffer.from('{}')), Buffer.from('garbage-after-the-stream')]));
    });
    expectStatusAndCode(then, and);
  });

  const failingRoute = async (status: number, expose: boolean, type: string | undefined): Promise<void> => {
    const app = express();
    app.get('/fail', (_req, _res, next) => {
      next(Object.assign(new Error('boom'), { status, expose, ...(type === undefined ? {} : { type }) }));
    });
    app.use(errorHandler);
    response = await withTestServer(app, (agent) => agent.get('/fail'));
  };
  const failureSteps = (when: DefineStepFunction, then: DefineStepFunction, and: DefineStepFunction): void => {
    when(
      /^a route fails with status (\d+) and expose (true|false) and (?:no type|type "(.*)")$/,
      async (status: string, expose: string, type: string | undefined) => {
        await failingRoute(Number(status), expose === 'true', type);
      },
    );
    expectStatusAndCode(then, and);
  };

  test('An untyped 4xx error that is safe to expose maps to 400', ({ when, then, and }) => {
    failureSteps(when, then, and);
  });
  test('A body reader size error maps to 400', ({ when, then, and }) => {
    failureSteps(when, then, and);
  });
  test('An aborted request body maps to 400', ({ when, then, and }) => {
    failureSteps(when, then, and);
  });
  test('An exposed 403 from other middleware keeps its status', ({ when, then, and }) => {
    failureSteps(when, then, and);
  });
  test('An exposed 400 with an unrelated type is a generic bad request', ({ when, then, and }) => {
    failureSteps(when, then, and);
  });
  test('An AppError with a 4xx status keeps its own code and status', ({ when, then, and }) => {
    when(/^a route fails with a ConflictError$/, async () => {
      const app = express();
      app.get('/fail', (_req, _res, next) => {
        next(new ConflictError('already there'));
      });
      app.use(errorHandler);
      response = await withTestServer(app, (agent) => agent.get('/fail'));
    });
    expectStatusAndCode(then, and);
  });
  test('A 5xx error still maps to 500', ({ when, then, and }) => {
    failureSteps(when, then, and);
  });
  test('A 4xx error that is not exposed still maps to 500', ({ when, then, and }) => {
    failureSteps(when, then, and);
  });
  test('An OAuth error is answered in the OAuth body, not the envelope', ({ when, then, and }) => {
    when(/^a route fails with an OAuth "(.*)" error of status (\d+) saying "(.*)"$/, async (code: string, status: string, text: string) => {
      const app = express();
      app.get('/fail', (_req, _res, next) => {
        next(new OAuthError(code, text, Number(status)));
      });
      app.use(errorHandler);
      response = await withTestServer(app, (agent) => agent.get('/fail'));
    });
    then(/^the response status should be (\d+)$/, (status: string) => {
      expect(response.status).toBe(Number(status));
    });
    and(/^the response body should be exactly the OAuth error "(.*)" with "(.*)"$/, (code: string, text: string) => {
      expect(response.body).toEqual({ error: code, error_description: text });
    });
  });
});
