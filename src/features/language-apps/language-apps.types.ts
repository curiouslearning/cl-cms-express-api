/** An app's state in one language (spec 029). On devices `off` and `removed` are the same: not published. */
export const APP_STATES = ['on', 'off', 'removed'] as const;
export type AppState = (typeof APP_STATES)[number];
