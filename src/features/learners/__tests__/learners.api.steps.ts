import { defineFeature, loadFeature, type DefineStepFunction } from 'jest-cucumber';
import request, { type Response } from 'supertest';
import { createTestContext, featurePath, type TestContext } from '@test/support/test-app';
import type { ErrorBody } from '@/shared/http/error-handler';
import type { Learner } from '../learners.types';

const feature = loadFeature(featurePath(__dirname, 'learners.api.feature'));

defineFeature(feature, (test) => {
  let ctx: TestContext;
  let response: Response;
  let existing: Learner | undefined;

  beforeEach(() => {
    ctx = createTestContext();
    existing = undefined;
  });

  afterEach(() => {
    ctx.handle.close();
  });

  const register = (name: string, email: string): request.Test =>
    request(ctx.app).post('/api/learners').send({ name, email });

  const currentLearnerId = (): string => {
    if (!existing) throw new Error('No learner was created in a Given step');
    return existing.id;
  };

  // Shared step definitions ---------------------------------------------------

  const givenLearnerExists = (step: DefineStepFunction): void => {
    step(
      /^a learner named "(.*)" with email "(.*)" exists$/,
      async (name: string, email: string) => {
        const res = await register(name, email).expect(201);
        existing = res.body as Learner;
      },
    );
  };

  const whenIRegister = (step: DefineStepFunction): void => {
    step(
      /^I register a learner named "(.*)" with email "(.*)"$/,
      async (name: string, email: string) => {
        response = await register(name, email);
      },
    );
  };

  const thenStatusIs = (step: DefineStepFunction): void => {
    step(/^the response status should be (\d+)$/, (status: string) => {
      expect(response.status).toBe(Number(status));
    });
  };

  const thenErrorCodeIs = (step: DefineStepFunction): void => {
    step(/^the error code should be "(.*)"$/, (code: string) => {
      expect((response.body as ErrorBody).error.code).toBe(code);
    });
  };

  const thenLearnerMatches = (step: DefineStepFunction): void => {
    step(
      /^the response should contain a learner named "(.*)" with email "(.*)"$/,
      (name: string, email: string) => {
        const body = response.body as Learner;
        expect(body).toMatchObject({ name, email });
        expect(body.id).toEqual(expect.any(String));
        expect(Number.isNaN(Date.parse(body.createdAt))).toBe(false);
      },
    );
  };

  // Scenarios -----------------------------------------------------------------

  test('Registering a new learner', ({ when, then, and }) => {
    whenIRegister(when);
    thenStatusIs(then);
    thenLearnerMatches(and);
  });

  test('Registering a learner with an email that is already taken', ({ given, when, then, and }) => {
    givenLearnerExists(given);
    whenIRegister(when);
    thenStatusIs(then);
    thenErrorCodeIs(and);
  });

  test('Rejecting invalid learner details', ({ when, then, and }) => {
    whenIRegister(when);
    thenStatusIs(then);
    thenErrorCodeIs(and);
  });

  test('Listing learners', ({ given, and, when, then }) => {
    givenLearnerExists(given);
    givenLearnerExists(and);
    when('I list all learners', async () => {
      response = await request(ctx.app).get('/api/learners');
    });
    thenStatusIs(then);
    and(/^the response should contain (\d+) learners$/, (count: string) => {
      expect(response.body as Learner[]).toHaveLength(Number(count));
    });
  });

  test('Fetching an existing learner', ({ given, when, then, and }) => {
    givenLearnerExists(given);
    when('I fetch that learner', async () => {
      response = await request(ctx.app).get(`/api/learners/${currentLearnerId()}`);
    });
    thenStatusIs(then);
    thenLearnerMatches(and);
  });

  test('Fetching a learner that does not exist', ({ when, then, and }) => {
    when(/^I fetch the learner with id "(.*)"$/, async (id: string) => {
      response = await request(ctx.app).get(`/api/learners/${id}`);
    });
    thenStatusIs(then);
    thenErrorCodeIs(and);
  });

  test('Deleting a learner', ({ given, when, then, and }) => {
    givenLearnerExists(given);
    when('I delete that learner', async () => {
      response = await request(ctx.app).delete(`/api/learners/${currentLearnerId()}`);
    });
    thenStatusIs(then);
    and('fetching that learner should return 404', async () => {
      await request(ctx.app).get(`/api/learners/${currentLearnerId()}`).expect(404);
    });
  });
});
