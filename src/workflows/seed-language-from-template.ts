import { ConflictError, NotFoundError } from '@/shared/http/errors';

/**
 * Seed a language's asset lists from a template language (spec 020, CLT-122).
 *
 * A WORKFLOW: an ordered write across several models, spelled out here and nowhere else. No database trigger and no
 * hidden side-effect of a model or repository does any part of it; every step below names the models it writes. The
 * workflow imports no feature internals: it takes ports (wired in `src/app.ts`) that are the ordinary create rules of
 * each feature, so the rows and their library registry rows are written exactly as when an editor adds them.
 *
 * Every step is per-row idempotent (a text already in the target is skipped), so a run that stopped half-way is
 * completed by running it again.
 *
 * The target must be `draft`: that is checked before every copy step, so a status change between steps stops the run
 * with the same 409. A change during a step can still let that step finish (accepted: nothing is locked). The counts
 * returned are the rows THIS run created; under concurrent seeding of the same language they can be lower than the
 * number of template items, because the other run created the rest.
 */
export interface SeedResult {
  words: number;
  sentences: number;
}

export interface SeedLanguageFromTemplatePorts {
  /** The language's status, or undefined when it does not exist. */
  language: (code: string) => Promise<{ status: string } | undefined>;
  words: {
    list: (languageCode: string) => Promise<{ text: string; tags: string[] }[]>;
    create: (word: { languageCode: string; text: string; gloss: string; tags: string[] }) => Promise<'created' | 'taken'>;
  };
  sentences: {
    list: (languageCode: string) => Promise<{ text: string }[]>;
    create: (sentence: { languageCode: string; text: string; gloss: string }) => Promise<'created' | 'taken'>;
  };
}

/** The tag every seeded word carries; added unless already there or the 20-tag limit of a word is reached. */
export const TEMPLATE_TAG = 'template';
const MAX_TAGS = 20;

export const templateTags = (tags: readonly string[]): string[] =>
  tags.includes(TEMPLATE_TAG) || tags.length >= MAX_TAGS ? [...tags] : [...tags, TEMPLATE_TAG];

export class SeedLanguageFromTemplate {
  constructor(private readonly ports: SeedLanguageFromTemplatePorts) {}

  /**
   * Copies the words and sentences of `from` into `to`, in this order: `assertTargetInSetup`, `copyWords`,
   * `assertTargetInSetup` again, `copySentences`. When `from` is `to`, or `from` does not exist, nothing is copied and both counts are 0.
   * Graphemes, phonemes and syllables are never copied (they are script-specific).
   */
  async run(from: string, to: string): Promise<SeedResult> {
    await this.assertTargetInSetup(to);
    if (from === to || !(await this.ports.language(from))) return { words: 0, sentences: 0 };
    const words = await this.copyWords(from, to);
    await this.assertTargetInSetup(to);
    const sentences = await this.copySentences(from, to);
    return { words, sentences };
  }

  /**
   * Step 1. Writes nothing. Reads `languages`: 404 when the target does not exist, 409 `Language "<code>" is not in
   * setup` unless its status is `draft`.
   */
  async assertTargetInSetup(to: string): Promise<void> {
    const language = await this.ports.language(to);
    if (!language) throw new NotFoundError(`Language "${to}" not found`);
    if (language.status !== 'draft') throw new ConflictError(`Language "${to}" is not in setup`);
  }

  /**
   * Step 2. Writes `words` of the target (and, through the word create rule, one `library_assets` registry row per
   * word): `text` = the template text, `gloss` = the template text, `tags` = the template tags plus `template`, no
   * segments, no audio. Reads `words` of both languages. Skips texts the target already has. Returns the number created.
   */
  async copyWords(from: string, to: string): Promise<number> {
    const have = new Set((await this.ports.words.list(to)).map((word) => word.text));
    let created = 0;
    for (const word of await this.ports.words.list(from)) {
      if (have.has(word.text)) continue;
      if ((await this.ports.words.create({ languageCode: to, text: word.text, gloss: word.text, tags: templateTags(word.tags) })) === 'created') created += 1;
    }
    return created;
  }

  /**
   * Step 3. Writes `sentences` of the target (and, through the sentence create rule, one `library_assets` registry row
   * per sentence): `text` = the template text, `gloss` = the template text, no audio. Reads `sentences` of both
   * languages. Skips texts the target already has. Returns the number created.
   */
  async copySentences(from: string, to: string): Promise<number> {
    const have = new Set((await this.ports.sentences.list(to)).map((sentence) => sentence.text));
    let created = 0;
    for (const sentence of await this.ports.sentences.list(from)) {
      if (have.has(sentence.text)) continue;
      if ((await this.ports.sentences.create({ languageCode: to, text: sentence.text, gloss: sentence.text })) === 'created') created += 1;
    }
    return created;
  }
}
