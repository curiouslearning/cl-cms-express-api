import type { McpTokenRecord } from './mcp-tokens.repository';

/** Mock seed data. Hashes are placeholders: these tokens cannot be used to authenticate. */
export const mcpTokensFixtures = (): McpTokenRecord[] => [
  {
    id: 'b0000000-0000-4000-8000-000000000001',
    ownerEmail: 'editor@curiouslearning.org',
    name: 'Laptop uploader',
    permission: 'edit',
    tokenHash: 'mock-hash-1',
    last4: '9f3a',
    createdAt: new Date('2026-06-01T10:00:00.000Z'),
    expiresAt: new Date('2026-08-30T10:00:00.000Z'),
  },
  {
    id: 'b0000000-0000-4000-8000-000000000002',
    ownerEmail: 'contributor@curiouslearning.org',
    name: 'Translation pipeline',
    permission: 'upload',
    tokenHash: 'mock-hash-2',
    last4: '41c0',
    createdAt: new Date('2026-06-15T10:00:00.000Z'),
    expiresAt: new Date('2026-09-13T10:00:00.000Z'),
  },
];
