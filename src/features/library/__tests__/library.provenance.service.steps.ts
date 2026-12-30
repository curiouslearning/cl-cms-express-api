import { autoBindSteps, loadFeature, type StepDefinitions } from 'jest-cucumber';
import type { SoundAudio } from '@/shared/data/asset-registry';
import type { UnitHandle } from '@/shared/data/unit-of-work';
import { featurePath } from '@test/support/test-app';
import type { AudioVersionRecord } from '../library.audio-versions.repository';
import { createProvenanceService, type LibraryProvenanceDraft } from '../library.provenance.service';
import { contentMarkerOf } from '../library.reviews.marker';
import type { ReviewState, StateReview } from '../library.reviews.repository';
import type { SourceItem } from '../library.source';
import type { SnapshotItem } from '../library.types';

const itemOf = (id: string, type: 'word' | 'grapheme', text = id): SourceItem =>
  ({ asset: { id, type, text, gloss: null, pronunciation: null }, detail: type === 'word' ? { type, segments: [] } : { type, sounds: [] } }) as unknown as SourceItem;

const steps: StepDefinitions = ({ given, when, then }) => {
  let items: Map<string, SourceItem>;
  let audio: Map<string, string>;
  let sounds: Map<string, SoundAudio[]>;
  let versions: AudioVersionRecord[];
  let own: Map<string, StateReview>;
  let recordings: Map<string, StateReview>;
  let taken: string[];
  let record: LibraryProvenanceDraft | undefined;

  const reviewOf = (assetId: string, audioVersionId: string | null, state: string): StateReview => {
    const item = items.get(assetId);
    if (!item) throw new Error(`No asset ${assetId}`);
    return { assetId, audioVersionId, state: state as ReviewState, contentFingerprint: contentMarkerOf(item), createdAt: new Date('2026-12-30T09:00:00.000Z') };
  };
  const keep = (assetId: string, soundId: string | null, name: string, state?: string): void => {
    const id = `v-${name}`;
    const version = versions.filter((row) => row.assetId === assetId && row.soundId === soundId).length + 1;
    versions.push({ id, assetId, soundId, version, fingerprint: `fp-${name}` } as AudioVersionRecord);
    if (state !== undefined) recordings.set(id, reviewOf(assetId, id, state));
  };

  given(/^a language "en" with the word "(.*)", the word "(.*)" and the letter "(.*)" with the sounds "s1" and "s2"$/, (first: string, second: string, letter: string) => {
    items = new Map([
      [first, itemOf(first, 'word')],
      [second, itemOf(second, 'word')],
      [letter, itemOf(letter, 'grapheme')],
    ]);
    audio = new Map();
    sounds = new Map();
    versions = [];
    own = new Map();
    recordings = new Map();
    taken = [];
  });
  given(/^"(.*)" is in the state "(.*)"$/, (id: string, state: string) => {
    own.set(id, reviewOf(id, null, state));
  });
  given(/^"(.*)" serve[sd] the recording "(.*)", in the state "(.*)"$/, (id: string, name: string, state: string) => {
    keep(id, null, name, state);
    audio.set(id, `fp-${name}`);
  });
  given(/^"(.*)" serves the recordings "(.*)" for "(.*)" and "(.*)" for "(.*)", "y" in the state "(.*)"$/, (id: string, first: string, s1: string, second: string, s2: string, state: string) => {
    keep(id, s1, first);
    keep(id, s2, second, state);
    audio.set(id, 'fp-letter');
    sounds.set('fp-letter', [{ soundId: s1, fingerprint: `fp-${first}` }, { soundId: s2, fingerprint: `fp-${second}` }]);
  });
  given(/^"(.*)" serves a recording that no version was kept of$/, (id: string) => {
    audio.set(id, 'fp-unknown');
  });
  given(/^the text of "(.*)" changed since$/, (id: string) => {
    items.set(id, itemOf(id, 'word', 'another text'));
  });

  when(/^the assets "(.*)" are recorded by "(.*)"$/, async (keys: string, by: string) => {
    const service = createProvenanceService({
      snapshots: {
        capture: (languageCode, createdBy) => {
          const held = [...items.values()].map(({ asset }) => ({ assetId: asset.id, type: asset.type, key: `en.${asset.type}.${asset.id}`, audioFingerprint: audio.get(asset.id) ?? null }) as SnapshotItem);
          return Promise.resolve({
            items: held,
            keep: () => {
              taken.push(createdBy);
              return Promise.resolve(`${languageCode}-snapshot`);
            },
          });
        },
      },
      items: () => Promise.resolve([...items.values()]),
      reviews: { currentByLanguage: () => Promise.resolve(own), currentRecordingsByLanguage: () => Promise.resolve(recordings) },
      audioVersions: { listByLanguage: () => Promise.resolve(versions) },
      soundAudioOf: (fingerprint) => Promise.resolve(sounds.get(fingerprint)),
    });
    record = await service.record('en', keys === '' ? [] : keys.split(', '), by);
  });

  then(/^the record should name the snapshot "(.*)", kept only when asked, by "(.*)"$/, async (id: string, by: string) => {
    expect(taken).toEqual([]);
    expect(await record?.keepSnapshot?.({} as UnitHandle)).toBe(id);
    expect(taken).toEqual([by]);
  });
  then('the recorded assets should be:', (rows: Record<string, string>[]) => {
    expect(
      record?.assets.map(({ key, review, recordings: served }) => ({
        key,
        state: review.state,
        changed: review.changedSince ? 'yes' : 'no',
        recordings: served.map((one) => `${one.soundId ?? '-'} v${String(one.version ?? '?')} ${one.state}`).join(', '),
      })),
    ).toEqual(rows);
  });
  then('the record should name no snapshot and no asset', () => {
    expect(record).toEqual({ assets: [], keepSnapshot: null });
  });
  then('no snapshot should have been taken', () => {
    expect(taken).toEqual([]);
  });
};

autoBindSteps([loadFeature(featurePath(__dirname, 'library.provenance.service.feature'))], [steps]);
