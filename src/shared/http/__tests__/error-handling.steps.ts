import { defineFeature, loadFeature, type DefineStepFunction } from 'jest-cucumber';
import request, { type Response } from 'supertest';
import { createTestContext, featurePath, type TestContext } from '@test/support/test-app';
import type { ErrorBody } from '../error-handler';

const feature = loadFeature(featurePath(__dirname, 'error-handling.feature'));

defineFeature(feature, (test) => {
  let ctx: TestContext;
  let response: Response;

  beforeEach(() => {
    ctx = createTestContext();
  });

  afterEach(() => {
    ctx.handle.close();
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
      response = await request(ctx.app).get(url);
    });
    expectStatusAndCode(then, and);
  });

  test('Sending malformed JSON', ({ when, then, and }) => {
    when(/^I POST the raw body "(.*)" to "(.*)"$/, async (body: string, url: string) => {
      response = await request(ctx.app).post(url).set('Content-Type', 'application/json').send(body);
    });
    expectStatusAndCode(then, and);
  });

  test('A body over 100 kB is rejected with 413 in the error envelope', ({ when, then, and }) => {
    when(/^I POST a JSON body of (\d+) kB to "(.*)"$/, async (kb: string, url: string) => {
      const body = JSON.stringify({ name: 'x'.repeat(Number(kb) * 1024), email: 'big@example.org' });
      response = await request(ctx.app).post(url).set('Content-Type', 'application/json').send(body);
    });
    expectStatusAndCode(then, and);
  });

  test('An unsupported charset is rejected with 415', ({ when, then, and }) => {
    when(
      /^I POST the raw body "(.*)" to "(.*)" with content type "(.*)"$/,
      async (body: string, url: string, type: string) => {
        response = await request(ctx.app).post(url).set('Content-Type', type).send(body);
      },
    );
    expectStatusAndCode(then, and);
  });
});
