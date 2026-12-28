import type { UserRecord } from './users.repository';

/** One user per role. Send `X-Mock-User: <email>` to act as any of them under mock auth. */
export const MOCK_USERS = {
  admin: 'admin@curiouslearning.org',
  editor: 'editor@curiouslearning.org',
  contributor: 'contributor@curiouslearning.org',
} as const;

/** The fixture users' ids, by role (stable, so scenarios can name them). */
export const MOCK_USER_IDS = {
  admin: 'b1000000-0000-4000-8000-000000000001',
  editor: 'b1000000-0000-4000-8000-000000000002',
  contributor: 'b1000000-0000-4000-8000-000000000003',
} as const;

export const usersFixtures = (): UserRecord[] => [
  {
    id: MOCK_USER_IDS.admin,
    email: MOCK_USERS.admin,
    role: 'admin',
    note: 'Platform owner',
    addedBy: null,
    autoAddManifest: null,
    reviewLanguages: null,
    createdAt: new Date('2026-03-01T08:00:00.000Z'),
    deactivatedAt: null,
    deactivatedBy: null,
  },
  {
    id: MOCK_USER_IDS.editor,
    email: MOCK_USERS.editor,
    role: 'user',
    note: 'Content team',
    addedBy: MOCK_USERS.admin,
    autoAddManifest: null,
    reviewLanguages: null,
    createdAt: new Date('2026-03-03T08:00:00.000Z'),
    deactivatedAt: null,
    deactivatedBy: null,
  },
  {
    id: MOCK_USER_IDS.contributor,
    email: MOCK_USERS.contributor,
    role: 'contributor',
    note: 'French translation partner',
    addedBy: MOCK_USERS.admin,
    autoAddManifest: 'a0000000-0000-4000-8000-000000000004',
    reviewLanguages: null,
    createdAt: new Date('2026-04-10T08:00:00.000Z'),
    deactivatedAt: null,
    deactivatedBy: null,
  },
];
