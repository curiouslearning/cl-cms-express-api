import { asMockUnit, BatchError } from '@/shared/data/unit-of-work';
import { bySoundThenNewest, type AudioVersionRecord, type AudioVersionsRepository } from './library.audio-versions.repository';

export interface MockAudioVersionsOptions {
  languageExists?: (code: string) => Promise<boolean>;
  /** The keyed lock the language delete holds (shared by the mock repositories). */
  lockLanguage?: <T>(code: string, run: () => Promise<T>) => Promise<T>;
}

/** In-memory audio versions (Git Issue #39). */
export function createMockAudioVersionsRepository({ languageExists = () => Promise.resolve(true), lockLanguage = (_code, run) => run() }: MockAudioVersionsOptions = {}): AudioVersionsRepository {
  const versions = new Map<string, AudioVersionRecord>();
  const copy = (row: AudioVersionRecord): AudioVersionRecord => ({ ...row });

  return {
    record: (version, unit) =>
      lockLanguage(version.languageCode, async () => {
        if (!(await languageExists(version.languageCode))) throw new BatchError(0, 'no-language');
        const slot = [...versions.values()].filter((row) => row.slot === version.slot);
        const known = slot.find((row) => row.fingerprint === version.fingerprint);
        if (known) return copy(known);
        const row: AudioVersionRecord = { ...version, version: Math.max(0, ...slot.map((earlier) => earlier.version)) + 1 };
        versions.set(row.id, row);
        asMockUnit(unit).undo.push(() => versions.delete(row.id));
        return copy(row);
      }),
    find: (id) => {
      const row = versions.get(id);
      return Promise.resolve(row ? copy(row) : undefined);
    },
    countByLanguage: (languageCode) => Promise.resolve([...versions.values()].filter((row) => row.languageCode === languageCode).length),
    listFor: (assetId) => Promise.resolve([...versions.values()].filter((row) => row.assetId === assetId).sort(bySoundThenNewest).map(copy)),
    listByLanguage: (languageCode) => Promise.resolve([...versions.values()].filter((row) => row.languageCode === languageCode).map(copy)),
  };
}
