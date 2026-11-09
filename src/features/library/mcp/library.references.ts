import { z } from 'zod';
import { ValidationError } from '@/shared/http/errors';

/**
 * The reference resolver (spec 021, A1): inside an item, one asset names another in whichever form is convenient (a
 * word's segment as a grapheme text, a sound id or `{ grapheme, phoneme }`), and the resolver turns it into the id the
 * storage keeps (a word segment still stores a sound id). Each asset type registers the forms it accepts under a
 * slot (`word.segment`, `grapheme.sound`; `syllable.asset` and `sentence.asset` are reserved for assets that will name
 * them, and no tool uses them yet); a new form is one `register` call, no
 * new tool and no new column.
 *
 * Batched: `resolveAll` collects every reference, works out which lookup kinds the batch needs, fetches each kind
 * once for the language, and resolves every reference from that data. Its cost is the number of kinds, never the
 * number of references.
 */
export type Resolution =
  | { kind: 'resolved'; id: string }
  /** More than one match: `candidates` names them (phoneme labels for a grapheme with several sounds). */
  | { kind: 'ambiguous'; candidates: string[] }
  | { kind: 'unresolved'; reason: string };

/** What each lookup kind returns for a language. */
export interface GraphemeLookup {
  id: string;
  text: string;
  sounds: { id: string; phoneme: { id: string; label: string } }[];
}
export interface PhonemeLookup {
  id: string;
  label: string;
}
export interface TextAssetLookup {
  id: string;
  key: string;
  text: string;
}
export interface LibraryLookups {
  graphemes: GraphemeLookup[];
  phonemes: PhonemeLookup[];
  syllables: TextAssetLookup[];
  sentences: TextAssetLookup[];
}

/** One lookup per kind and language: the data a batch of references is resolved from. */
export type LookupSources = { [K in keyof LibraryLookups]: (language: string) => Promise<LibraryLookups[K]> };

export interface ReferenceForm {
  /** For messages ("sound id", "grapheme text"). */
  name: string;
  /** The lookup kind this form reads. */
  kind: string;
  /** Whether the value has the shape of this form (no lookup). */
  accepts: (value: unknown) => boolean;
  /** A definite answer from the fetched data, or `undefined` when the value names nothing here (try the next form). */
  resolve: (value: unknown, data: unknown) => Resolution | undefined;
}

/** A form over a known lookup kind, with `data` typed. */
export function defineForm<K extends keyof LibraryLookups>(form: {
  name: string;
  kind: K;
  accepts: (value: unknown) => boolean;
  resolve: (value: unknown, data: LibraryLookups[K]) => Resolution | undefined;
}): ReferenceForm {
  return { ...form, resolve: (value, data) => form.resolve(value, data as LibraryLookups[K]) };
}

export interface ReferenceToResolve {
  slot: string;
  value: unknown;
}

export interface ReferenceResolver {
  /** Adds a form to a slot; forms are tried in registration order. */
  register: (slot: string, form: ReferenceForm) => void;
  /** The forms a slot accepts, for messages and tests. */
  forms: (slot: string) => readonly ReferenceForm[];
  /** One resolution per reference, in order; each needed lookup kind is fetched once. */
  resolveAll: (language: string, references: readonly ReferenceToResolve[]) => Promise<Resolution[]>;
}

export function createReferenceResolver(sources: Record<string, (language: string) => Promise<unknown>>): ReferenceResolver {
  const slots = new Map<string, ReferenceForm[]>();
  const formsOf = (slot: string): ReferenceForm[] => slots.get(slot) ?? [];

  return {
    register: (slot, form) => {
      slots.set(slot, [...formsOf(slot), form]);
    },
    forms: formsOf,
    resolveAll: async (language, references) => {
      const accepted = references.map(({ slot, value }) => formsOf(slot).filter((form) => form.accepts(value)));
      const needed = new Set(accepted.flat().map((form) => form.kind));
      const data = new Map<string, unknown>();
      await Promise.all(
        [...needed].map(async (kind) => {
          const source = sources[kind];
          if (!source) throw new Error(`No lookup source for the reference kind "${kind}"`);
          data.set(kind, await source(language));
        }),
      );
      return references.map(({ slot, value }, index): Resolution => {
        const forms = accepted[index] ?? [];
        if (forms.length === 0) {
          const names = formsOf(slot).map((form) => form.name).join(', ');
          return { kind: 'unresolved', reason: `${JSON.stringify(value)} is not a recognised form for ${slot} (accepted: ${names})` };
        }
        for (const form of forms) {
          const found = form.resolve(value, data.get(form.kind));
          if (found) return found;
        }
        return { kind: 'unresolved', reason: `Nothing in "${language}" matches ${JSON.stringify(value)} (tried: ${forms.map((form) => form.name).join(', ')})` };
      });
    },
  };
}

const isUuid = (value: unknown): value is string => typeof value === 'string' && z.uuid().safeParse(value).success;
const isText = (value: unknown): value is string => typeof value === 'string' && value.trim() !== '';
const pairOf = (value: unknown): { grapheme: string; phoneme?: string } | undefined => {
  const parsed = z.object({ grapheme: z.string().min(1), phoneme: z.string().min(1).optional() }).strict().safeParse(value);
  return parsed.success ? (parsed.data.phoneme === undefined ? { grapheme: parsed.data.grapheme } : { grapheme: parsed.data.grapheme, phoneme: parsed.data.phoneme }) : undefined;
};

/** The sound a grapheme stands for: its only sound, or the one with `phoneme` (a label or a phoneme id). */
function soundOfGrapheme(grapheme: GraphemeLookup, phoneme?: string): Resolution {
  if (phoneme !== undefined) {
    // A label is stored NFC and trimmed, so it is compared normalised; an id is compared as sent.
    const label = phoneme.normalize('NFC').trim();
    const found = grapheme.sounds.find((sound) => sound.phoneme.id === phoneme || sound.phoneme.label === label);
    return found
      ? { kind: 'resolved', id: found.id }
      : { kind: 'unresolved', reason: `Grapheme "${grapheme.text}" has no sound for the phoneme "${label}" (its phonemes: ${grapheme.sounds.map((s) => s.phoneme.label).join(', ') || 'none'})` };
  }
  const [only, ...more] = grapheme.sounds;
  if (!only) return { kind: 'unresolved', reason: `Grapheme "${grapheme.text}" has no sounds; add a sound to it first` };
  if (more.length === 0) return { kind: 'resolved', id: only.id };
  return { kind: 'ambiguous', candidates: grapheme.sounds.map((sound) => sound.phoneme.label) };
}

const textAssetForms = (kind: 'syllables' | 'sentences'): ReferenceForm[] => [
  defineForm({
    name: 'id',
    kind,
    accepts: isUuid,
    resolve: (value, data) => {
      const found = data.find((asset) => asset.id === value);
      return found ? { kind: 'resolved', id: found.id } : undefined;
    },
  }),
  defineForm({
    name: 'key',
    kind,
    accepts: isText,
    resolve: (value, data) => {
      const found = data.find((asset) => asset.key === value);
      return found ? { kind: 'resolved', id: found.id } : undefined;
    },
  }),
  defineForm({
    name: 'text',
    kind,
    accepts: isText,
    resolve: (value, data) => {
      const text = String(value).normalize('NFC').trim();
      const found = data.find((asset) => asset.text === text);
      return found ? { kind: 'resolved', id: found.id } : undefined;
    },
  }),
];

/** Registers the forms of every library asset type. */
export function registerLibraryForms(resolver: ReferenceResolver): void {
  // A word's segment: a sound id, a grapheme (id or text) or `{ grapheme, phoneme? }`.
  resolver.register(
    'word.segment',
    defineForm({
      name: 'sound id',
      kind: 'graphemes',
      accepts: isUuid,
      resolve: (value, data) => {
        const found = data.flatMap((grapheme) => grapheme.sounds).find((sound) => sound.id === value);
        return found ? { kind: 'resolved', id: found.id } : undefined;
      },
    }),
  );
  resolver.register(
    'word.segment',
    defineForm({
      name: 'grapheme id',
      kind: 'graphemes',
      accepts: isUuid,
      resolve: (value, data) => {
        const found = data.find((grapheme) => grapheme.id === value);
        return found ? soundOfGrapheme(found) : undefined;
      },
    }),
  );
  resolver.register(
    'word.segment',
    defineForm({
      name: 'grapheme text',
      kind: 'graphemes',
      accepts: isText,
      resolve: (value, data) => {
        const text = String(value).normalize('NFC').trim();
        const found = data.find((grapheme) => grapheme.text === text);
        return found ? soundOfGrapheme(found) : undefined;
      },
    }),
  );
  resolver.register(
    'word.segment',
    defineForm({
      name: '{ grapheme, phoneme }',
      kind: 'graphemes',
      accepts: (value) => pairOf(value) !== undefined,
      resolve: (value, data) => {
        const pair = pairOf(value);
        if (!pair) return undefined;
        const text = pair.grapheme.normalize('NFC').trim();
        const found = data.find((grapheme) => grapheme.id === pair.grapheme || grapheme.text === text);
        return found ? soundOfGrapheme(found, pair.phoneme) : undefined;
      },
    }),
  );

  // A grapheme's sound: a phoneme id or label.
  resolver.register(
    'grapheme.sound',
    defineForm({
      name: 'phoneme id',
      kind: 'phonemes',
      accepts: isUuid,
      resolve: (value, data) => {
        const found = data.find((phoneme) => phoneme.id === value);
        return found ? { kind: 'resolved', id: found.id } : undefined;
      },
    }),
  );
  resolver.register(
    'grapheme.sound',
    defineForm({
      name: 'phoneme label',
      kind: 'phonemes',
      accepts: isText,
      resolve: (value, data) => {
        const label = String(value).normalize('NFC').trim();
        const found = data.find((phoneme) => phoneme.label === label);
        return found ? { kind: 'resolved', id: found.id } : undefined;
      },
    }),
  );

  // Syllables and sentences have no composition: a reference only identifies the asset.
  for (const form of textAssetForms('syllables')) resolver.register('syllable.asset', form);
  for (const form of textAssetForms('sentences')) resolver.register('sentence.asset', form);
}

/** The resolver of the library tools: every asset type's forms, over `sources`. */
export function createLibraryReferenceResolver(sources: LookupSources): ReferenceResolver {
  const resolver = createReferenceResolver(sources);
  registerLibraryForms(resolver);
  return resolver;
}

type Unresolved = Exclude<Resolution, { kind: 'resolved' }>;

/** The issue for one reference that did not resolve, naming where it was (`path`, for example `['segments', 2]`). */
function referenceIssue(path: (string | number)[], resolution: Unresolved): { path: (string | number)[]; message: string } {
  const where = path.map(String).join('.');
  const message =
    resolution.kind === 'ambiguous'
      ? `${where} matches several sounds (phonemes: ${resolution.candidates.join(', ')}); name one with { "grapheme": "...", "phoneme": "..." }`
      : `${where}: ${resolution.reason}`;
  return { path, message };
}

/** A VALIDATION error for a reference that did not resolve. */
export function referenceError(path: (string | number)[], resolution: Unresolved): ValidationError {
  return referenceErrors([{ path, resolution }]);
}

/** One VALIDATION error for every reference that did not resolve, so a client fixes them all in one round. */
export function referenceErrors(failures: readonly { path: (string | number)[]; resolution: Unresolved }[]): ValidationError {
  const issues = failures.map(({ path, resolution }) => referenceIssue(path, resolution));
  return new ValidationError(issues.map((issue) => issue.message).join('; '), issues);
}
