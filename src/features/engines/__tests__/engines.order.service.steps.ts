import { autoBindSteps, loadFeature, type StepDefinitions } from 'jest-cucumber';
import { featurePath } from '@test/support/test-app';
import { reverseHostLocale } from '@test/support/host-locale';
import { enginesFixtures } from '../engines.fixtures';
import { createMockEnginesRepository } from '../engines.repository.mock';

const steps: StepDefinitions = ({ given, when, then }) => {
  let restore: () => void = () => undefined;
  let engines: string[] = [];
  let reservations: string[] = [];
  let coreReservations: string[] = [];

  afterEach(() => {
    restore();
  });

  const list = (text: string): string[] => text.split(', ');

  given('the host compares text in reverse', () => {
    ({ restore } = reverseHostLocale());
  });

  when(/^I list engines and engine slug reservations with the slugs "([^"]*)"$/, async (slugs: string) => {
    const seed = enginesFixtures();
    const [engine] = seed.engines;
    const [reservation] = seed.engineSlugs;
    if (!engine || !reservation) throw new Error('No engine fixture');
    const repository = createMockEnginesRepository({
      ...seed,
      engines: list(slugs).map((slug) => ({ ...engine, slug })),
      engineSlugs: list(slugs).map((slug) => ({ ...reservation, slug })),
    });
    engines = (await repository.findAll()).map((row) => row.slug);
    reservations = (await repository.findEngineSlugReservations()).map((row) => row.slug);
  });

  when(/^I list the core slug reservations "([^"]*)"$/, async (pairs: string) => {
    const seed = enginesFixtures();
    const [reservation] = seed.coreSlugs;
    if (!reservation) throw new Error('No core slug fixture');
    const coreSlugs = list(pairs).map((pair) => {
      const [engineSlug = '', slug = ''] = pair.split('/');
      return { ...reservation, engineSlug, slug };
    });
    coreReservations = (await createMockEnginesRepository({ ...seed, coreSlugs }).findCoreSlugReservations()).map(
      (row) => `${row.engineSlug}/${row.slug}`,
    );
  });

  then(/^the engines should be in the order "([^"]*)"$/, (order: string) => {
    expect(engines.join(', ')).toBe(order);
  });
  then(/^the engine slug reservations should be in the order "([^"]*)"$/, (order: string) => {
    expect(reservations.join(', ')).toBe(order);
  });
  then(/^the core slug reservations should be in the order "([^"]*)"$/, (order: string) => {
    expect(coreReservations.join(', ')).toBe(order);
  });
};

autoBindSteps([loadFeature(featurePath(__dirname, 'engines.order.service.feature'))], [steps]);
