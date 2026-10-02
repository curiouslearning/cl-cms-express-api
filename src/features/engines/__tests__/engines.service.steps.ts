import { defineFeature, loadFeature } from 'jest-cucumber';
import { captureError, expectErrorNamed } from '@test/support/service-steps';
import { featurePath } from '@test/support/test-app';
import { createMockEnginesRepository } from '../engines.repository.mock';
import { createEnginesService } from '../engines.service';
import type { EngineSlugReservation } from '../engines.types';

const feature = loadFeature(featurePath(__dirname, 'engines.service.feature'));

defineFeature(feature, (test) => {
  let clock: Date;
  let reservation: EngineSlugReservation;
  let thrown: unknown;

  const service = () => createEnginesService({ repository: createMockEnginesRepository(), now: () => clock });

  beforeEach(() => {
    clock = new Date();
    thrown = undefined;
  });

  test('A reservation records who reserved the slug and when', ({ given, when, then, and }) => {
    given(/^the clock reads "(.*)"$/, (iso: string) => {
      clock = new Date(iso);
    });
    when(/^"(.*)" reserves the engine slug "(.*)"$/, async (by: string, slug: string) => {
      reservation = await service().reserveEngineSlug({ slug, confirmed: true }, by);
    });
    then(/^the reservation should be created by "(.*)" at "(.*)"$/, (by: string, iso: string) => {
      expect(reservation).toMatchObject({ createdBy: by, createdAt: iso });
    });
    and('the reservation should not be initialized', () => {
      expect(reservation.initialized).toBe(false);
    });
  });

  const tryReserveCore = (
    when: (matcher: RegExp, fn: (by: string, slug: string, engine: string) => Promise<void>) => void,
  ): void => {
    when(/^"(.*)" tries to reserve the core slug "(.*)" under "(.*)"$/, async (by, slug, engine) => {
      thrown = await captureError(() => service().reserveCoreSlug(engine, { slug, confirmed: true }, by));
    });
  };

  test('Core slugs need an uploaded engine', ({ when, then }) => {
    tryReserveCore(when);
    then(/^a "(.*)" should be raised$/, (name: string) => {
      expectErrorNamed(thrown, name);
    });
  });

  test('Core slugs are unique per engine', ({ when, then }) => {
    tryReserveCore(when);
    then(/^a "(.*)" should be raised$/, (name: string) => {
      expectErrorNamed(thrown, name);
    });
  });
});
