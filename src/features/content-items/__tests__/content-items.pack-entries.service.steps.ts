import { autoBindSteps, loadFeature, type StepDefinitions } from 'jest-cucumber';
import { featurePath } from '@test/support/test-app';
import {
  classifyEntries,
  classifyEntry,
  DEFAULT_PACK_LIMITS,
  PACK_CACHE_CONTROL,
  packContentType,
  shownName,
  PackEntryError,
  type PackEntry,
  type PackLimits,
} from '../content-items.pack-entries';

const ITEM_ID = '7c9e6679-7425-40de-944b-e07fc1f90ae7';
/** `static/packs/<id>/files/`: what the content key adds in front of the entry name. */
const KEY_PREFIX_BYTES = `static/packs/${ITEM_ID}/files/`.length;

/** Gherkin text: `\"` is a quote, `\\` one backslash, and `<TAB>`, `<NFC é>`, `<NFD é>` the characters they name. */
const unescape = (text: string): string =>
  text
    .replaceAll('\\"', '"')
    .replaceAll('\\\\', '\\')
    .replaceAll('<TAB>', '\t')
    .replaceAll('<NFC é>', 'é')
    .replaceAll('<NFC É>', 'É')
    .replaceAll('<NFD é>', 'é');

const entry = (name: string, size = 10, flags: Partial<PackEntry> = {}): PackEntry => ({
  name,
  uncompressedSize: size,
  isEncrypted: false,
  isSymlink: false,
  ...flags,
});

const steps: StepDefinitions = ({ given, when, then }) => {
  let limits: PackLimits = DEFAULT_PACK_LIMITS;
  let result: { kept: string[]; skippedEmpty: string[] } | undefined;
  let refused: unknown;

  beforeEach(() => {
    limits = DEFAULT_PACK_LIMITS;
    result = undefined;
    refused = undefined;
  });

  const classify = (entries: PackEntry[]): void => {
    result = undefined;
    refused = undefined;
    try {
      const classified = classifyEntries(entries, ITEM_ID, limits);
      result = { kept: classified.kept.map((e) => e.name), skippedEmpty: classified.skippedEmpty };
    } catch (error: unknown) {
      refused = error;
    }
  };
  const names = (list: string): string[] => unescape(list).split(', ');

  then(/^the entry "(.*)" of (\d+) bytes(.*) should be (.*)$/, (name: string, size: string, flags: string, outcome: string) => {
    const result = classifyEntry(
      entry(unescape(name), Number(size), { isSymlink: flags.includes('symlink'), isEncrypted: flags.includes('encrypted') }),
      ITEM_ID,
    );
    if (outcome === 'kept') expect(result).toEqual({ outcome: 'keep' });
    else if (outcome === 'skipped') expect(result.outcome).toBe('skip');
    else expect(result).toEqual({ outcome: 'refuse', message: unescape(/^refused with "(.*)"$/.exec(outcome)?.[1] ?? '?') });
  });

  const segmentOf = (bytes: number): string => 'a'.repeat(bytes);
  /** An entry name made of 200-byte folders, so its content key is exactly `bytes` long. */
  const nameForKeyOf = (bytes: number): string => {
    const parts: string[] = [];
    let left = bytes - KEY_PREFIX_BYTES;
    while (left > 201) {
      parts.push(segmentOf(200));
      left -= 201;
    }
    parts.push(segmentOf(left));
    return parts.join('/');
  };

  then(/^an entry with a name part of (\d+) bytes should be kept$/, (bytes: string) => {
    expect(classifyEntry(entry(`dir/${segmentOf(Number(bytes))}`), ITEM_ID)).toEqual({ outcome: 'keep' });
  });

  then(/^an entry with a name part of (\d+) bytes should be refused saying "(.*)"$/, (bytes: string, words: string) => {
    const result = classifyEntry(entry(`dir/${segmentOf(Number(bytes))}`), ITEM_ID);
    expect(result.outcome === 'refuse' && result.message).toContain(words);
  });

  then(/^an entry whose content key would be (\d+) bytes should be kept$/, (bytes: string) => {
    expect(classifyEntry(entry(nameForKeyOf(Number(bytes))), ITEM_ID)).toEqual({ outcome: 'keep' });
  });

  then(/^an entry whose content key would be (\d+) bytes should be refused saying "(.*)"$/, (bytes: string, words: string) => {
    const result = classifyEntry(entry(nameForKeyOf(Number(bytes))), ITEM_ID);
    expect(result.outcome === 'refuse' && result.message).toContain(words);
  });

  then(
    /^the refusal of an entry whose (name part|content key) is too long should show at most (\d+) characters of its name, with "…" in the middle$/,
    (part: string, max: string) => {
      const name = part === 'name part' ? `start-${segmentOf(300)}-end.png` : `start/${nameForKeyOf(1100).slice(6)}`;
      const result = classifyEntry(entry(name), ITEM_ID);
      if (result.outcome !== 'refuse') throw new Error('Expected a refusal');
      const shown = /"(.*)"/.exec(result.message)?.[1] ?? '';
      expect(Array.from(shown).length).toBeLessThanOrEqual(Number(max));
      expect(shown).toContain('…');
      expect(shown.startsWith(name.slice(0, 20))).toBe(true);
      expect(shown.endsWith(name.slice(-20))).toBe(true);
    },
  );

  then(/^the name "(.*)" should be shown as "(.*)"$/, (name: string, shown: string) => {
    expect(shownName(name)).toBe(shown);
  });

  given(/^the limits of (\d+) files and (\d+) bytes$/, (files: string, bytes: string) => {
    limits = { maxFiles: Number(files), maxBytes: Number(bytes) };
  });

  when(/^the entries "([^"]*)" are classified$/, (list: string) => {
    classify(names(list).map((name) => entry(name)));
  });

  when(/^the entries "(.*)" of (\d+) bytes each are classified$/, (list: string, size: string) => {
    classify(names(list).map((name) => entry(name, name.endsWith('/') ? 0 : Number(size))));
  });

  when(/^the entries "(.*)" of sizes "(.*)" are classified$/, (list: string, sizes: string) => {
    const each = sizes.split(', ').map(Number);
    classify(names(list).map((name, i) => entry(name, each[i])));
  });

  when(/^(\d+) entries of (\d+) bytes? each are classified$/, (count: string, size: string) => {
    classify(Array.from({ length: Number(count) }, (_, i) => entry(`f${String(i)}.bin`, Number(size))));
  });

  then(/^they should be (refused with ".*"|kept as ".*")$/, (outcome: string) => {
    const refusedWith = /^refused with "(.*)"$/.exec(outcome);
    if (refusedWith) {
      expect(refused).toBeInstanceOf(PackEntryError);
      expect((refused as Error).message).toBe(unescape(refusedWith[1] ?? ''));
    } else {
      expect(refused).toBeUndefined();
      expect(result?.kept).toEqual(names(/^kept as "(.*)"$/.exec(outcome)?.[1] ?? ''));
    }
  });

  then(/^the skipped empty files should be "(.*)"$/, (list: string) => {
    expect(result?.skippedEmpty).toEqual(names(list));
  });

  then(/^the default limits should be (\d+) files and (\d+) bytes$/, (files: string, bytes: string) => {
    expect(DEFAULT_PACK_LIMITS).toEqual({ maxFiles: Number(files), maxBytes: Number(bytes) });
  });

  then(/^the content type of "(.*)" should be "(.*)"$/, (path: string, type: string) => {
    expect(packContentType(path)).toBe(type);
  });

  then(/^the pack Cache-Control should be "(.*)"$/, (value: string) => {
    expect(PACK_CACHE_CONTROL).toBe(value);
  });
};

autoBindSteps([loadFeature(featurePath(__dirname, 'content-items.pack-entries.service.feature'))], [steps]);
