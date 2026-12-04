import { defineFeature, loadFeature } from 'jest-cucumber';
import { captureError, expectErrorNamed } from '@test/support/service-steps';
import { featurePath } from '@test/support/test-app';
import { createMockEnginesRepository } from '../engines.repository.mock';
import { createEnginesService } from '../engines.service';
import type { Engine, EngineSlugReservation } from '../engines.types';

const feature = loadFeature(featurePath(__dirname, 'engines.service.feature'));

defineFeature(feature, (test) => {
  let clock: Date;
  let reservation: EngineSlugReservation;
  let thrown: unknown;

  /** The engines whose gameplay data schema the apps feature was asked for (spec 040). */
  let schemaAsks: string[] = [];
  const gameplaySchemaOf = (slug: string) => {
    schemaAsks.push(slug);
    return Promise.resolve({ app: null, schema: null });
  };
  const service = () => createEnginesService({ repository: createMockEnginesRepository(), gameplaySchemaOf, now: () => clock });

  beforeEach(() => {
    clock = new Date();
    thrown = undefined;
    schemaAsks = [];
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

  test("Changing an engine's cacheable setting schedules one rebuild (spec 029)", ({ when, then, and }) => {
    const reasons: string[] = [];
    let engine: Engine | undefined;
    when(/^an editor sets cacheable of "(.*)" to "(true|false)"$/, async (slug: string, value: string) => {
      const svc = createEnginesService({
        repository: createMockEnginesRepository(),
        gameplaySchemaOf,
        onChange: (reason) => {
          reasons.push(reason);
          return Promise.resolve();
        },
      });
      engine = await svc.update(slug, { cacheable: value === 'true' });
    });
    then(
      /^the engine should be returned with cacheable "(true|false)" and orientation "(.*)"$/,
      (value: string, orientation: string) => {
        expect(engine).toMatchObject({ cacheable: value === 'true', orientation });
      },
    );
    and(/^one rebuild should be scheduled for "(.*)"$/, (reason: string) => {
      expect(reasons).toEqual([reason]);
    });
  });

  test("An unknown engine's gameplay data schema is not found, and the apps feature is not asked (spec 040)", ({ when, then, and }) => {
    when(/^the gameplay data schema of the engine "(.*)" is read$/, async (slug: string) => {
      thrown = await captureError(() => service().schemaOf(slug));
    });
    then(/^a "(.*)" should be raised$/, (name: string) => {
      expectErrorNamed(thrown, name);
    });
    and('the apps feature should not have been asked for a schema', () => {
      expect(schemaAsks).toEqual([]);
    });
  });
});
