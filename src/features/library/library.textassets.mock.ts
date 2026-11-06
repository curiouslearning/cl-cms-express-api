import { atomic, type AssetRegistryWriter, type AssetType, type MockUnit } from '@/shared/data/asset-registry';
import type { RegistryFacts } from './library.facts';
import { byTextThenId, type NoLanguage, type NotFound, type Referenced, type Taken, type TextAssetRepository } from './library.repository';

/** The row shape every text asset shares (syllable and sentence). */
interface TextRow {
  id: string;
  languageCode: string;
  text: string;
  createdAt: Date;
  updatedAt: Date;
}

export interface MockTextAssetsDeps<R extends TextRow> {
  type: AssetType;
  /** The registry facts of a row (text and fingerprints). */
  facts: (row: R) => RegistryFacts;
  /** The registry writer (the mock's registry, possibly wrapped by a test to inject failures). */
  writer: AssetRegistryWriter<MockUnit>;
  languageExists: (code: string) => Promise<boolean>;
  lockLanguage: <T>(code: string, run: () => Promise<T>) => Promise<T>;
  countReferences: (targets: readonly { type: string; id: string }[]) => Promise<number>;
}

const copy = <T>(value: T): T => structuredClone(value);

/**
 * An in-memory text asset repository: every write is all-or-nothing with its registry row (the rows and the registry
 * roll back together through the `MockUnit`), as a Postgres transaction would be.
 */
export function createMockTextAssets<R extends TextRow>({
  type,
  facts,
  writer,
  languageExists,
  lockLanguage,
  countReferences,
}: MockTextAssetsDeps<R>): TextAssetRepository<R> {
  const rows = new Map<string, R>();
  const taken = (languageCode: string, text: string, exceptId?: string): boolean =>
    [...rows.values()].some((row) => row.languageCode === languageCode && row.text === text && row.id !== exceptId);

  const write = <T>(run: (unit: MockUnit) => Promise<T>): Promise<T> =>
    atomic((unit) => {
      const saved = copy([...rows]);
      unit.undo.push(() => {
        rows.clear();
        for (const [id, row] of saved) rows.set(id, row);
      });
      return run(unit);
    });

  return {
    list: (languageCode) => Promise.resolve(copy([...rows.values()].filter((row) => row.languageCode === languageCode)).sort(byTextThenId)),
    find: (id) => Promise.resolve(copy(rows.get(id))),
    insert: (row) =>
      lockLanguage(row.languageCode, () =>
        write(async (unit): Promise<R | Taken | NoLanguage> => {
          if (!(await languageExists(row.languageCode))) return 'no-language';
          if (rows.has(row.id) || taken(row.languageCode, row.text)) return 'taken';
          rows.set(row.id, copy(row));
          await writer.register(unit, { id: row.id, languageCode: row.languageCode, type, ...facts(row), at: row.createdAt });
          return copy(row);
        }),
      ),
    update: (id, patch) =>
      write(async (unit): Promise<R | NotFound | Taken> => {
        const row = rows.get(id);
        if (!row) return 'not-found';
        if (Object.keys(patch).length === 0) return copy(row);
        const text = (patch as { text?: string }).text;
        if (text !== undefined && taken(row.languageCode, text, id)) return 'taken';
        Object.assign(row, copy(patch));
        await writer.touch(unit, id, { ...facts(row), at: (patch as { updatedAt?: Date }).updatedAt ?? new Date() });
        return copy(row);
      }),
    delete: (id) => {
      const language = rows.get(id)?.languageCode;
      const run = (): Promise<R | NotFound | Referenced> =>
        write(async (unit) => {
          const row = rows.get(id);
          if (!row) return 'not-found';
          const referenced = await countReferences([{ type, id }]);
          if (referenced > 0) return { referenced };
          rows.delete(id);
          await writer.retire(unit, id, new Date());
          return copy(row);
        });
      return language === undefined ? run() : lockLanguage(language, run);
    },
    count: (languageCode) => Promise.resolve([...rows.values()].filter((row) => row.languageCode === languageCode).length),
  };
}
