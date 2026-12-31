import { atomic, type AssetRegistryWriter, type AssetType, type MockUnit } from '@/shared/data/asset-registry';
import { asMockUnit, BatchError } from '@/shared/data/unit-of-work';
import type { RegistryFacts } from './library.facts';
import { byTextThenId, type NoLanguage, type NotFound, type Referenced, type Taken, type TextAssetRepository } from './library.repository';

/** The row shape every text asset shares (syllable, sentence, UI text). */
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
  /** What must be unique per language (default: the text; UI text: its app key). */
  slotOf?: (row: R) => string;
  /** List order (default: the text, then id). */
  order?: (a: R, b: R) => number;
}

/** The in-memory store also answers any filter over its rows (what a kind's own extra reads use). */
export type MockTextAssets<R extends TextRow> = TextAssetRepository<R> & { rowsWhere: (match: (row: R) => boolean) => Promise<R[]> };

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
  slotOf = (row) => row.text,
  order = byTextThenId,
}: MockTextAssetsDeps<R>): MockTextAssets<R> {
  const rows = new Map<string, R>();
  const taken = (languageCode: string, slot: string, exceptId?: string): boolean =>
    [...rows.values()].some((row) => row.languageCode === languageCode && slotOf(row) === slot && row.id !== exceptId);
  /** The row a patch would make takes a slot another row of its language holds. */
  const clashes = (row: R, patch: object): boolean => {
    const slot = slotOf({ ...row, ...patch });
    return slot !== slotOf(row) && taken(row.languageCode, slot, row.id);
  };

  /** Puts the undo of the collection on `unit`: what runs when the unit that owns it fails. */
  const remember = (unit: MockUnit): void => {
    const saved = copy([...rows]);
    unit.undo.push(() => {
      rows.clear();
      for (const [id, row] of saved) rows.set(id, row);
    });
  };

  const write = <T>(run: (unit: MockUnit) => Promise<T>): Promise<T> =>
    atomic((unit) => {
      remember(unit);
      return run(unit);
    });

  return {
    list: (languageCode) => Promise.resolve(copy([...rows.values()].filter((row) => row.languageCode === languageCode)).sort(order)),
    find: (id) => Promise.resolve(copy(rows.get(id))),
    findExisting: (ids) => Promise.resolve(new Set(ids.filter((id) => rows.has(id)))),
    insert: (row) =>
      lockLanguage(row.languageCode, () =>
        write(async (unit): Promise<R | Taken | NoLanguage> => {
          if (!(await languageExists(row.languageCode))) return 'no-language';
          if (rows.has(row.id) || taken(row.languageCode, slotOf(row))) return 'taken';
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
        if (clashes(row, patch)) return 'taken';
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
    insertMany: async (batch, handle) => {
      remember(asMockUnit(handle));
      const stored: R[] = [];
      for (const [index, row] of batch.entries()) {
        if (!(await languageExists(row.languageCode))) throw new BatchError(index, 'no-language');
        if (rows.has(row.id) || taken(row.languageCode, slotOf(row))) throw new BatchError(index, 'taken');
        rows.set(row.id, copy(row));
        stored.push(copy(row));
      }
      return stored;
    },
    updateMany: (updates, handle) => {
      remember(asMockUnit(handle));
      const stored: R[] = [];
      for (const [index, { id, patch }] of updates.entries()) {
        const row = rows.get(id);
        if (!row) throw new BatchError(index, 'not-found');
        if (clashes(row, patch)) throw new BatchError(index, 'taken');
        Object.assign(row, copy(patch));
        stored.push(copy(row));
      }
      return Promise.resolve(stored);
    },
    lockMany: () => Promise.resolve(),
    findMany: (ids) => Promise.resolve(ids.flatMap((id) => (rows.has(id) ? [copy(rows.get(id) as R)] : []))),
    rowsWhere: (match) => Promise.resolve(copy([...rows.values()].filter(match)).sort(order)),
  };
}
