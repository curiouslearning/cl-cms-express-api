import { autoBindSteps, loadFeature, type StepDefinitions } from 'jest-cucumber';
import { featurePath } from '@test/support/test-app';
import {
  canonicalJson,
  fileFingerprint,
  graphemeAudioFingerprint,
  graphemeContentFingerprint,
  legacyFileFingerprint,
  phonemeContentFingerprint,
  sentenceContentFingerprint,
  sha256,
  snapshotDigest,
  syllableContentFingerprint,
  wordContentFingerprint,
} from '../fingerprint';

const steps: StepDefinitions = ({ then }) => {
  then(/^the canonical JSON of (.*) should be (.*)$/, (input: string, expected: string) => {
    expect(canonicalJson(JSON.parse(input))).toBe(expected);
  });

  then(/^a word fingerprint for "(.*)" is the same however the data is ordered$/, (text: string) => {
    const a = wordContentFingerprint({ text, gloss: 'book', tags: ['a', 'b'], segments: ['s1', 's2'] });
    const b = wordContentFingerprint({ segments: ['s1', 's2'], tags: ['a', 'b'], gloss: 'book', text });
    expect(a).toBe(b);
    expect(a).toMatch(/^[0-9a-f]{64}$/);
  });

  then('a word fingerprint changes with the text, the gloss, the tags and the segments', () => {
    const base = { text: 't', gloss: 'g', tags: ['x'], segments: ['s'] };
    const all = [
      base,
      { ...base, text: 'u' },
      { ...base, gloss: 'h' },
      { ...base, tags: ['y'] },
      { ...base, segments: ['s', 't'] },
    ].map(wordContentFingerprint);
    expect(new Set(all).size).toBe(5);
  });

  then('a word with null tags and a word with no tags have the same fingerprint', () => {
    const base = { text: 't', gloss: null, segments: [] };
    expect(wordContentFingerprint({ ...base, tags: null })).toBe(wordContentFingerprint({ ...base, tags: [] }));
  });

  then('the grapheme, phoneme, syllable and sentence fingerprints change only with their own fields', () => {
    const g = { text: 'a', notes: null, imageFingerprint: null, sounds: [{ id: 's', phonemeId: 'p', sortOrder: 0 }] };
    expect(graphemeContentFingerprint(g)).toBe(graphemeContentFingerprint({ ...g }));
    expect(graphemeContentFingerprint({ ...g, notes: 'n' })).not.toBe(graphemeContentFingerprint(g));
    expect(graphemeContentFingerprint({ ...g, imageFingerprint: 'i' })).not.toBe(graphemeContentFingerprint(g));
    expect(graphemeContentFingerprint({ ...g, sounds: [{ id: 's', phonemeId: 'q', sortOrder: 0 }] })).not.toBe(graphemeContentFingerprint(g));
    expect(phonemeContentFingerprint({ label: 'a', ipa: null })).not.toBe(phonemeContentFingerprint({ label: 'a', ipa: 'a' }));
    expect(syllableContentFingerprint({ text: 'ka' })).not.toBe(syllableContentFingerprint({ text: 'ke' }));
    expect(sentenceContentFingerprint({ text: 'x', gloss: null })).not.toBe(sentenceContentFingerprint({ text: 'x', gloss: 'y' }));
  });

  then(
    /^the audio fingerprint of "(.*)" typed "(.*)" of (\d+) bytes with checksum "(.*)" is the SHA-256 of "(.*)"$/,
    (key: string, contentType: string, size: string, checksum: string, formula: string) => {
      expect(fileFingerprint('audio', { key, contentType, size: Number(size), checksum })).toBe(sha256(formula));
    },
  );

  then(/^the image fingerprint uses the prefix "(.*)"$/, (prefix: string) => {
    const file = { key: 'k', contentType: 'image/png', size: 1, checksum: 'sha256:x' };
    expect(fileFingerprint('image', file)).toBe(sha256(`${prefix}k|image/png|1|sha256:x`));
  });

  then('a different checksum or size gives a different fingerprint', () => {
    const file = { key: 'k', contentType: 'audio/ogg', size: 1, checksum: 'md5:a' };
    const base = fileFingerprint('audio', file);
    expect(fileFingerprint('audio', { ...file, checksum: 'md5:b' })).not.toBe(base);
    expect(fileFingerprint('audio', { ...file, size: 2 })).not.toBe(base);
    expect(fileFingerprint('audio', { ...file })).toBe(base);
  });

  then(
    /^the legacy fingerprint of key "(.*)" typed "(.*)" updated at "(.*)" is the SHA-256 of "(.*)"$/,
    (key: string, contentType: string, at: string, formula: string) => {
      expect(legacyFileFingerprint(key, contentType, new Date(at))).toBe(sha256(formula));
      expect(legacyFileFingerprint(key, null, new Date(at))).toBe(sha256(`legacy|${key}||${at}`));
    },
  );

  then('a grapheme whose sounds have no audio has a null audio fingerprint', () => {
    expect(graphemeAudioFingerprint([])).toBeNull();
    expect(graphemeAudioFingerprint([null, null])).toBeNull();
  });

  then("a grapheme with audio on one of two sounds has a fingerprint that depends on the sound order", () => {
    const first = graphemeAudioFingerprint(['f', null]);
    const second = graphemeAudioFingerprint([null, 'f']);
    expect(first).toMatch(/^[0-9a-f]{64}$/);
    expect(first).not.toBe(second);
  });

  then('the snapshot digest is the same for items in any order and changes with any fingerprint', () => {
    const a = { assetId: 'a', contentFingerprint: 'c1', audioFingerprint: null };
    const b = { assetId: 'b', contentFingerprint: 'c2', audioFingerprint: 'x' };
    expect(snapshotDigest([a, b])).toBe(snapshotDigest([b, a]));
    expect(snapshotDigest([a, { ...b, audioFingerprint: 'y' }])).not.toBe(snapshotDigest([a, b]));
    expect(snapshotDigest([a, { ...b, contentFingerprint: 'c3' }])).not.toBe(snapshotDigest([a, b]));
    expect(snapshotDigest([a])).not.toBe(snapshotDigest([a, b]));
  });
};

autoBindSteps([loadFeature(featurePath(__dirname, 'fingerprint.service.feature'))], [steps]);
