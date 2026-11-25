import { autoBindSteps, loadFeature, type StepDefinitions } from 'jest-cucumber';
import { featurePath } from '@test/support/test-app';
import { createMemoryObjectStore, type ObjectStore } from '@/shared/storage/object-store';
import { deletePublicFiles } from '../content-items.public-files';

const steps: StepDefinitions = ({ given, when, then }) => {
  let store: ObjectStore;
  let deletes: string[] = [];
  let failDelete = new Set<string>();
  let failList = false;
  let warnings: { msg: string; fields: Record<string, unknown> }[] = [];
  let answer: boolean | undefined;

  const put = async (key: string): Promise<void> => {
    await store.putBytes(key, Buffer.from('x'), 'application/octet-stream');
  };
  const putPack = async (id: string, files: number): Promise<void> => {
    await put(`static/packs/${id}/manifest.json`);
    for (let i = 1; i <= files; i += 1) await put(`static/packs/${id}/files/${String(i)}.png`);
  };
  const open = (): void => {
    const inner = createMemoryObjectStore();
    deletes = [];
    failDelete = new Set();
    failList = false;
    warnings = [];
    store = {
      ...inner,
      delete: async (key) => {
        deletes.push(key);
        if (failDelete.has(key)) throw new Error('permission denied');
        await inner.delete(key);
      },
      list: async (prefix) => {
        if (failList) throw new Error('bucket unavailable');
        return inner.list(prefix);
      },
    };
  };

  given(/^a content store holding a pack "(.*)" with (\d+) files and its icon, and a pack "(.*)"$/, async (id: string, files: string, other: string) => {
    open();
    await putPack(id, Number(files));
    await put(`static/icons/${id}.png`);
    await putPack(other, 1);
  });

  given(/^a content store holding a pack "([^"]*)"$/, async (id: string) => {
    open();
    await putPack(id, 1);
  });

  given(/^the content store fails to delete "(.*)"$/, (key: string) => {
    failDelete.add(key);
  });

  given('the content store fails to list', () => {
    failList = true;
  });

  when(/^the public files of "(.*)" are deleted$/, async (id: string) => {
    answer = await deletePublicFiles(store, id, {
      logger: { warn: (msg, fields = {}) => warnings.push({ msg, fields }) },
      concurrency: 2,
    });
  });

  then(/^the answer should be that (every file is gone|some files remain)$/, (what: string) => {
    expect(answer).toBe(what === 'every file is gone');
  });

  then(/^the first delete should have been "(.*)" and the last "(.*)"$/, (first: string, last: string) => {
    expect(deletes[0]).toBe(first);
    expect(deletes.at(-1)).toBe(last);
    expect(deletes).toHaveLength(5);
  });

  then(/^the content store should hold only the pack "(.*)"$/, async (id: string) => {
    expect(await store.list('static/')).toEqual([`static/packs/${id}/files/1.png`, `static/packs/${id}/manifest.json`]);
  });

  then(/^a warning should name the key "(.*)"$/, (key: string) => {
    expect(warnings.map((warning) => warning.fields['key'])).toContain(key);
  });

  then(/^the content store should (still hold|not hold) "(.*)"$/, async (how: string, key: string) => {
    expect(await store.exists(key)).toBe(how === 'still hold');
  });
};

autoBindSteps([loadFeature(featurePath(__dirname, 'content-items.public-files.service.feature'))], [steps]);
