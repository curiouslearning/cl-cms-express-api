import type {
  CoreRecord,
  CoreSlugReservationRecord,
  EngineRecord,
  SlugReservationRecord,
} from './engines.repository';

/** Mock seed data. Slugs line up with the languages, content-items and manifests fixtures. */
export interface EnginesSeed {
  engines: EngineRecord[];
  cores: CoreRecord[];
  engineSlugs: SlugReservationRecord[];
  coreSlugs: CoreSlugReservationRecord[];
}

const at = (iso: string): Date => new Date(iso);

export const enginesFixtures = (): EnginesSeed => ({
  engines: [
    {
      slug: 'crwp',
      title: 'Curious Reader',
      urlTemplate: 'https://apps.curiouslearning.org/crwp/?book={book}&lang={lang}',
      userType: 'child',
      hasCoreLevel: true,
      orientation: 'portrait',
      cacheable: true,
      createdAt: at('2026-03-02T10:00:00.000Z'),
    },
    {
      slug: 'ftm',
      title: 'Feed The Monster',
      urlTemplate: 'https://apps.curiouslearning.org/ftm/?cr_lang={lang}',
      userType: 'child',
      hasCoreLevel: false,
      orientation: 'landscape',
      cacheable: true,
      createdAt: at('2026-03-01T10:00:00.000Z'),
    },
  ],
  cores: [
    { engineSlug: 'crwp', slug: 'my-family', title: 'My Family', createdAt: at('2026-05-10T08:00:00.000Z') },
    { engineSlug: 'crwp', slug: 'the-cat', title: 'The Cat', createdAt: at('2026-03-02T11:00:00.000Z') },
  ],
  engineSlugs: [
    { slug: 'crwp', createdBy: 'admin@curiouslearning.org', createdAt: at('2026-03-02T09:00:00.000Z') },
    { slug: 'ftm', createdBy: 'admin@curiouslearning.org', createdAt: at('2026-03-01T09:00:00.000Z') },
    { slug: 'letter-trace', createdBy: 'editor@curiouslearning.org', createdAt: at('2026-09-01T09:00:00.000Z') },
  ],
  coreSlugs: [
    {
      engineSlug: 'crwp',
      slug: 'my-family',
      createdBy: 'editor@curiouslearning.org',
      createdAt: at('2026-05-10T07:00:00.000Z'),
    },
    {
      engineSlug: 'crwp',
      slug: 'the-cat',
      createdBy: 'admin@curiouslearning.org',
      createdAt: at('2026-03-02T10:30:00.000Z'),
    },
  ],
});
