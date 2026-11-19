import type { StepDefinitions } from 'jest-cucumber';
import type { EnginesRepository } from '../engines.repository';
import type { Orientation } from '../engines.types';

/** Builds a fresh repository seeded with the fixtures, for each scenario. */
export type EnginesRepositoryFactory = () => Promise<EnginesRepository>;

/** `instanceof Date` fails for the mock: structuredClone builds Dates in another realm under Jest. */
const isDate = (value: unknown): boolean => Object.prototype.toString.call(value) === '[object Date]';

const list = (text: string): string[] => (text === '' ? [] : text.split(', '));
const pair = (text: string): [string, string] => {
  const [engineSlug = '', slug = ''] = text.split('/');
  return [engineSlug, slug];
};

/** The contract every EnginesRepository implementation must pass (engines.repository.feature). */
export const enginesRepositoryContract =
  (factory: EnginesRepositoryFactory): StepDefinitions =>
  ({ given, when, then, and }) => {
    let repo: EnginesRepository;
    let result: unknown;
    let outcomes: unknown[] = [];

    given('an engines repository seeded with the fixtures', async () => {
      repo = await factory();
      result = undefined;
      outcomes = [];
    });

    then(/^the engines should be "(.*)"$/, async (slugs: string) => {
      expect((await repo.findAll()).map((e) => e.slug)).toEqual(list(slugs));
    });

    then(/^the engine "(.*)" should have the title "(.*)"$/, async (slug: string, title: string) => {
      expect((await repo.findBySlug(slug))?.title).toBe(title);
    });

    and(/^the engine "(.*)" should not exist$/, async (slug: string) => {
      expect(await repo.findBySlug(slug)).toBeUndefined();
    });

    when(
      /^I upsert the engine "(.*)" titled "(.*)" created at "(.*)"$/,
      async (slug: string, title: string, createdAt: string) => {
        result = await repo.upsertEngine({
          slug,
          title,
          urlTemplate: `https://apps.example.org/${slug}/?lang={lang}`,
          userType: 'child',
          hasCoreLevel: false,
          orientation: 'landscape',
          cacheable: true,
          createdAt: new Date(createdAt),
        });
      },
    );

    and(/^the engine "(.*)" should have been created at "(.*)"$/, async (slug: string, createdAt: string) => {
      const engine = await repo.findBySlug(slug);
      expect(isDate(engine?.createdAt)).toBe(true);
      expect(engine?.createdAt.toISOString()).toBe(createdAt);
    });

    and(/^the upsert should have returned the engine "(.*)" titled "(.*)"$/, (slug: string, title: string) => {
      expect(result).toEqual({
        slug,
        title,
        urlTemplate: `https://apps.example.org/${slug}/?lang={lang}`,
        userType: 'child',
        hasCoreLevel: false,
        orientation: 'landscape',
        cacheable: true,
        createdAt: new Date('2026-03-02T10:00:00.000Z'),
      });
    });

    when(/^I set the orientation of "(.*)" to "(.*)"$/, async (slug: string, orientation: string) => {
      result = await repo.update(slug, { orientation: orientation as Orientation });
    });

    when(/^I set cacheable of "(.*)" to "(true|false)"$/, async (slug: string, value: string) => {
      result = await repo.update(slug, { cacheable: value === 'true' });
    });

    when(
      /^I change "(.*)" to the orientation "(.*)" and cacheable "(true|false)"$/,
      async (slug: string, orientation: string, value: string) => {
        result = await repo.update(slug, { orientation: orientation as Orientation, cacheable: value === 'true' });
      },
    );

    when(/^I apply an empty patch to "(.*)"$/, async (slug: string) => {
      result = await repo.update(slug, {});
    });

    then(/^the engine "(.*)" should be cacheable "(true|false)"$/, async (slug: string, value: string) => {
      expect((await repo.findBySlug(slug))?.cacheable).toBe(value === 'true');
    });

    then(/^the result should be the engine "(.*)" with orientation "(.*)"$/, async (slug: string, orientation: string) => {
      expect(result).toEqual({ ...(await repo.findBySlug(slug)), orientation });
    });

    and(/^the engine "(.*)" should have the orientation "(.*)"$/, async (slug: string, orientation: string) => {
      expect((await repo.findBySlug(slug))?.orientation).toBe(orientation);
    });

    then('there should be no result', () => {
      expect(result).toBeUndefined();
    });

    then(/^the cores should be "(.*)"$/, async (cores: string) => {
      expect((await repo.findCores()).map((c) => `${c.engineSlug}/${c.slug}`)).toEqual(list(cores));
    });

    and(/^the cores of "(.*)" should be "(.*)"$/, async (engineSlug: string, cores: string) => {
      expect((await repo.findCores(engineSlug)).map((c) => `${c.engineSlug}/${c.slug}`)).toEqual(list(cores));
    });

    when(/^I upsert the core "(.*)" titled "(.*)"$/, async (key: string, title: string) => {
      const [engineSlug, slug] = pair(key);
      result = await repo.upsertCore({ engineSlug, slug, title, createdAt: new Date('2026-10-01T00:00:00.000Z') });
    });

    and(/^the core "(.*)" should have the title "(.*)"$/, async (key: string, title: string) => {
      const [engineSlug, slug] = pair(key);
      const core = (await repo.findCores(engineSlug)).find((c) => c.slug === slug);
      expect(core).toEqual({ engineSlug, slug, title, createdAt: new Date('2026-10-01T00:00:00.000Z') });
      expect(result).toEqual(core);
    });

    then(/^the engine slug reservations should be "(.*)"$/, async (slugs: string) => {
      expect((await repo.findEngineSlugReservations()).map((r) => r.slug)).toEqual(list(slugs));
    });

    when(/^I reserve the engine slug "(.*)" for "(.*)"$/, async (slug: string, by: string) => {
      result = await repo.reserveEngineSlug({ slug, createdBy: by, createdAt: new Date('2026-10-02T00:00:00.000Z') });
    });

    then('the reservation should succeed', () => {
      expect(result).toBeDefined();
      expect(isDate((result as { createdAt?: unknown }).createdAt)).toBe(true);
    });

    then('the reservation should be refused', () => {
      expect(result).toBeUndefined();
    });

    and(/^the engine slug "(.*)" should still be reserved by "(.*)"$/, async (slug: string, by: string) => {
      const reservation = (await repo.findEngineSlugReservations()).find((r) => r.slug === slug);
      expect(reservation?.createdBy).toBe(by);
    });

    when(/^two requests reserve the engine slug "(.*)" at the same time$/, async (slug: string) => {
      const at = new Date('2026-10-02T00:00:00.000Z');
      outcomes = await Promise.all([
        repo.reserveEngineSlug({ slug, createdBy: 'admin@curiouslearning.org', createdAt: at }),
        repo.reserveEngineSlug({ slug, createdBy: 'editor@curiouslearning.org', createdAt: at }),
      ]);
    });

    when(/^two requests reserve the core slug "(.*)" at the same time$/, async (key: string) => {
      const [engineSlug, slug] = pair(key);
      const at = new Date('2026-10-02T00:00:00.000Z');
      outcomes = await Promise.all([
        repo.reserveCoreSlug({ engineSlug, slug, createdBy: 'admin@curiouslearning.org', createdAt: at }),
        repo.reserveCoreSlug({ engineSlug, slug, createdBy: 'editor@curiouslearning.org', createdAt: at }),
      ]);
    });

    then('exactly one reservation should succeed', () => {
      expect(outcomes.filter((outcome) => outcome !== undefined)).toHaveLength(1);
    });

    then(/^the core slug reservations should be "(.*)"$/, async (pairs: string) => {
      expect((await repo.findCoreSlugReservations()).map((r) => `${r.engineSlug}/${r.slug}`)).toEqual(list(pairs));
    });

    and(/^the core slug reservations of "(.*)" should be "(.*)"$/, async (engineSlug: string, pairs: string) => {
      expect((await repo.findCoreSlugReservations(engineSlug)).map((r) => `${r.engineSlug}/${r.slug}`)).toEqual(
        list(pairs),
      );
    });

    when(/^I reserve the core slug "(.*)"$/, async (key: string) => {
      const [engineSlug, slug] = pair(key);
      result = await repo.reserveCoreSlug({
        engineSlug,
        slug,
        createdBy: null,
        createdAt: new Date('2026-10-02T00:00:00.000Z'),
      });
    });
  };
