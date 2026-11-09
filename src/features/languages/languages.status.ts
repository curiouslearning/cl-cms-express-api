import { defineStateMachine } from '@/shared/state-machine';

const RETIRE_CONFIRM =
  'A language with content is retired, not deleted: its assets stay in the language library and it disappears from pickers and new manifests.';

/** The life cycle of a language (CLT-122): the only moves are the five below. */
export const languageStatus = defineStateMachine({
  states: ['draft', 'active', 'retired'] as const,
  transitions: { draft: ['active', 'retired'], active: ['draft', 'retired'], retired: ['active'] },
  initial: 'draft',
  stateMeta: {
    draft: { label: 'In setup' },
    active: { label: 'Active' },
    retired: { label: 'Retired', pickable: false },
  },
  transitionMeta: {
    'draft->active': { label: 'Activate' },
    'active->draft': { label: 'Move to setup' },
    'draft->retired': { label: 'Retire', confirm: RETIRE_CONFIRM },
    'active->retired': { label: 'Retire', confirm: RETIRE_CONFIRM },
    'retired->active': { label: 'Reactivate' },
  },
});

/** The one list of statuses is the machine's own. */
export type LanguageStatus = (typeof languageStatus.states)[number];
export const LANGUAGE_STATUSES = languageStatus.states;

/** Scripts are validated in code (the column is a varchar), so a new script needs no migration. */
export const LANGUAGE_SCRIPTS = ['Latin', 'Bengali', 'Arabic'] as const;
export type LanguageScript = (typeof LANGUAGE_SCRIPTS)[number];

export const LANGUAGE_DIRECTIONS = ['ltr', 'rtl'] as const;
export type LanguageDirection = (typeof LANGUAGE_DIRECTIONS)[number];
