import { asMockUnit } from '@/shared/data/unit-of-work';
import { bySoundThenNewest, type AudioVersionRecord, type AudioVersionsRepository } from './library.audio-versions.repository';

/** In-memory audio versions (Git Issue #39). */
export function createMockAudioVersionsRepository(): AudioVersionsRepository {
  const versions = new Map<string, AudioVersionRecord>();
  const copy = (row: AudioVersionRecord): AudioVersionRecord => ({ ...row });

  return {
    record: (version, unit) => {
      const slot = [...versions.values()].filter((row) => row.slot === version.slot);
      const known = slot.find((row) => row.fingerprint === version.fingerprint);
      if (known) return Promise.resolve(copy(known));
      const row: AudioVersionRecord = { ...version, version: Math.max(0, ...slot.map((earlier) => earlier.version)) + 1 };
      versions.set(row.id, row);
      asMockUnit(unit).undo.push(() => versions.delete(row.id));
      return Promise.resolve(copy(row));
    },
    find: (id) => {
      const row = versions.get(id);
      return Promise.resolve(row ? copy(row) : undefined);
    },
    listFor: (assetId) => Promise.resolve([...versions.values()].filter((row) => row.assetId === assetId).sort(bySoundThenNewest).map(copy)),
  };
}
