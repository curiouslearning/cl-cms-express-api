import type { LanguageRecord } from './languages.repository';

const language = (
  code: string,
  displayName: string,
  displayNameNative: string,
  createdAt: string,
  description = '',
): LanguageRecord => ({
  code,
  tagId: displayName,
  displayName,
  displayNameNative,
  languageInEnglishName: displayName,
  description,
  createdAt: new Date(createdAt),
  status: 'active',
  script: 'Latin',
  direction: 'ltr',
});

/** Mock seed data. `haitian-creole` has no content, so it is the one language that can be deleted. */
export const languagesFixtures = (): LanguageRecord[] => [
  language('en', 'English', 'English', '2026-03-01T12:00:00.000Z'),
  language('es', 'Spanish', 'Español', '2026-03-01T12:05:00.000Z'),
  language('fr', 'French', 'Français', '2026-04-11T09:00:00.000Z', 'Pilot for West Africa'),
  language('haitian-creole', 'Haitian Creole', 'Kreyòl ayisyen', '2026-09-24T15:00:00.000Z'),
  language('sw', 'Swahili', 'Kiswahili', '2026-05-10T09:00:00.000Z'),
];
