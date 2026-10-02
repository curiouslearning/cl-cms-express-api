import type { ManifestRecord } from './manifests.repository';
import type { ManifestEntry } from './manifests.types';

export const MANIFEST_IDS = {
  allDevelopment: 'a0000000-0000-4000-8000-000000000001',
  english: 'a0000000-0000-4000-8000-000000000002',
  spanish: 'a0000000-0000-4000-8000-000000000003',
  pilotStudy: 'a0000000-0000-4000-8000-000000000004',
} as const;

const entry = (
  engineSlug: string,
  langCode: string,
  overrides: Partial<ManifestEntry> = {},
): ManifestEntry => ({
  engineSlug,
  bookSlug: '',
  langCode,
  channel: 'production',
  pinnedVersion: null,
  title: null,
  userType: null,
  cacheable: true,
  ...overrides,
});

const manifest = (
  row: Pick<ManifestRecord, 'id' | 'type' | 'name' | 'entries'> & Partial<ManifestRecord> & { at: string },
): ManifestRecord => ({
  langCode: '',
  displayName: '',
  displayNameNative: '',
  description: '',
  enabled: true,
  updatedBy: 'admin@curiouslearning.org',
  createdAt: new Date(row.at),
  updatedAt: new Date(row.at),
  ...row,
});

/**
 * Mock seed data. The pilot study pins ftm/fr v1 (so cleanup keeps it) and references the
 * uninitialized "letter-trace" engine, so it shows a broken entry.
 */
export const manifestsFixtures = (): ManifestRecord[] => [
  manifest({
    id: MANIFEST_IDS.allDevelopment,
    type: 'other',
    name: 'all-development',
    description: 'Every development upload, added automatically',
    updatedBy: null,
    at: '2026-03-01T08:00:00.000Z',
    // Already reconciled: every tile with something in development, sorted by tile.
    entries: [
      entry('crwp', 'sw', { bookSlug: 'my-family', channel: 'development' }),
      entry('ftm', 'en', { channel: 'development' }),
      entry('ftm', 'es', { channel: 'development' }),
      entry('ftm', 'fr', { channel: 'development' }),
    ],
  }),
  manifest({
    id: MANIFEST_IDS.english,
    type: 'language',
    name: 'English',
    langCode: 'en',
    displayName: 'English',
    displayNameNative: 'English',
    at: '2026-03-05T08:00:00.000Z',
    updatedAt: new Date('2026-09-22T16:00:00.000Z'),
    updatedBy: 'editor@curiouslearning.org',
    entries: [entry('ftm', 'en'), entry('crwp', 'en', { bookSlug: 'the-cat', title: 'The Cat (English)' })],
  }),
  manifest({
    id: MANIFEST_IDS.spanish,
    type: 'language',
    name: 'Spanish',
    langCode: 'es',
    displayName: 'Spanish',
    displayNameNative: 'Español',
    at: '2026-03-07T08:00:00.000Z',
    entries: [entry('ftm', 'es')],
  }),
  manifest({
    id: MANIFEST_IDS.pilotStudy,
    type: 'other',
    name: 'West Africa pilot',
    description: 'French pilot, pinned to the build under study',
    enabled: false,
    at: '2026-04-15T08:00:00.000Z',
    entries: [entry('ftm', 'fr', { channel: 'development', pinnedVersion: 1 }), entry('letter-trace', 'fr')],
  }),
];
