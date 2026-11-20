import type { RequirementSet } from './requirements.types';

/**
 * POC: the requirement sets, hard-coded until they are stored (plan Phase 3). Only Feed The Monster has one, drafted
 * from its content schema (`src/features/apps/fixtures/ftm-content-schema.json`). Values marked GUESS need checking
 * against what FTM really needs.
 */
export const FTM_REQUIREMENTS: RequirementSet = {
  engineSlug: 'ftm',
  note:
    'POC draft (CLT-129). The counts are examples from Miguel, not what FTM really needs. Praise words and ' +
    'voice-over audio are left out: the library has no type for them yet (CLT-124).',
  rules: [
    {
      key: 'letters',
      label: 'Letters with their sounds',
      assetType: 'grapheme',
      filter: {},
      // GUESS: Miguel's example, as a floor.
      minCount: 32,
      // PIN (question 6): every letter must pass, though FTM English spells with `q` and has no recording for it.
      allMustPass: true,
      // Hidden-prompt letter levels (matchSound) are sound only.
      validations: [{ type: 'audioRequired', severity: 'blocking' }],
    },
    {
      key: 'words',
      label: 'Words for first-letter and spelling levels',
      assetType: 'word',
      // GUESS: FTM's words are picked by a tag. `usedBy` would need an app id, but requirements belong to the engine (PIN).
      filter: { tag: 'ftm' },
      // GUESS: Miguel's example.
      minCount: 180,
      validations: [
        // Hidden spelling levels (spellSound) are sound only.
        { type: 'audioRequired', severity: 'blocking' },
        // GUESS (question 5): the most stones a Word level shows. FTM English words have up to 6.
        { type: 'maxStones', severity: 'warning', max: 8 },
      ],
    },
  ],
};

export const REQUIREMENT_SETS: ReadonlyMap<string, RequirementSet> = new Map([[FTM_REQUIREMENTS.engineSlug, FTM_REQUIREMENTS]]);
