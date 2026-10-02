import { defineFeature, loadFeature } from 'jest-cucumber';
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

  test('Requesting an unknown route', ({ when, then, and }) => {
    when(/^I send a GET request to "(.*)"$/, async (url: string) => {
      response = await request(ctx.app).get(url);
    });
    then(/^the response status should be (\d+)$/, (status: string) => {
      expect(response.status).toBe(Number(status));
    });
    and(/^the error code should be "(.*)"$/, (code: string) => {
      expect((response.body as ErrorBody).error.code).toBe(code);
    });
  });

  test('Sending malformed JSON', ({ when, then, and }) => {
    when(/^I POST the raw body "(.*)" to "(.*)"$/, async (body: string, url: string) => {
      response = await request(ctx.app)
        .post(url)
        .set('Content-Type', 'application/json')
        .send(body);
    });
    then(/^the response status should be (\d+)$/, (status: string) => {
      expect(response.status).toBe(Number(status));
    });
    and(/^the error code should be "(.*)"$/, (code: string) => {
      expect((response.body as ErrorBody).error.code).toBe(code);
    });
  });
});
