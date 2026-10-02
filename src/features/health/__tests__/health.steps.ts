import { defineFeature, loadFeature } from 'jest-cucumber';
import request, { type Response } from 'supertest';
import { createTestContext, featurePath, type TestContext } from '@test/support/test-app';
import type { HealthResponse } from '../health.routes';

const feature = loadFeature(featurePath(__dirname, 'health.feature'));

defineFeature(feature, (test) => {
  let ctx: TestContext;
  let response: Response;

  beforeEach(() => {
    ctx = createTestContext();
  });

  afterEach(() => {
    ctx.handle.close();
  });

  test('Service reports it is healthy', ({ when, then, and }) => {
    when('I request GET /health', async () => {
      response = await request(ctx.app).get('/health');
    });

    then(/^the response status should be (\d+)$/, (status: string) => {
      expect(response.status).toBe(Number(status));
    });

    and(/^the response should report status "(.*)"$/, (status: string) => {
      const body = response.body as HealthResponse;
      expect(body.status).toBe(status);
      expect(typeof body.uptime).toBe('number');
    });
  });
});
