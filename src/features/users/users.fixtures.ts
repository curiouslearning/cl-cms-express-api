import type { UserRecord } from './users.repository';

/** One user per role. Send `X-Mock-User: <email>` to act as any of them under mock auth. */
export const MOCK_USERS = {
  admin: 'admin@curiouslearning.org',
  editor: 'editor@curiouslearning.org',
  contributor: 'contributor@curiouslearning.org',
} as const;

export const usersFixtures = (): UserRecord[] => [
  {
    email: MOCK_USERS.admin,
    role: 'admin',
    note: 'Platform owner',
    addedBy: null,
    autoAddManifest: null,
    createdAt: new Date('2026-03-01T08:00:00.000Z'),
  },
  {
    email: MOCK_USERS.editor,
    role: 'user',
    note: 'Content team',
    addedBy: MOCK_USERS.admin,
    autoAddManifest: null,
    createdAt: new Date('2026-03-03T08:00:00.000Z'),
  },
  {
    email: MOCK_USERS.contributor,
    role: 'contributor',
    note: 'French translation partner',
    addedBy: MOCK_USERS.admin,
    autoAddManifest: 'a0000000-0000-4000-8000-000000000004',
    createdAt: new Date('2026-04-10T08:00:00.000Z'),
  },
];
