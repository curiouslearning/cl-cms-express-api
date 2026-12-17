/** What a manifest is for (#121 Q5): one `language` manifest per language drives Publish; the others are not published. */
export const GAME_MANIFEST_PURPOSES = ['language', 'study', 'pilot', 'other'] as const;
export type GameManifestPurpose = (typeof GAME_MANIFEST_PURPOSES)[number];
