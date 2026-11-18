import { existsSync, mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { autoBindSteps, loadFeature, type StepDefinitions } from 'jest-cucumber';
import { featurePath } from '@test/support/test-app';
import { fakeGcsBucket } from '@test/support/fake-gcs-bucket';
import { contentConfigOf, loadEnv } from '@/config/env';
import { createPostgresRepositories, createRepositories, type Repositories } from '@/shared/data/repositories';
import type { Database } from '@/shared/db/client';
import { createLocalObjectStore, type ObjectStore } from '../object-store';
import { createConfiguredObjectStore } from '../object-store-config';

const bytes = (text: string): Uint8Array => new TextEncoder().encode(text);

const steps: StepDefinitions = ({ given, when, then }) => {
  let scratch: string;
  let content: ObjectStore;
  let uploads: ObjectStore;
  let source: NodeJS.ProcessEnv;
  let opened: string[];

  beforeEach(() => {
    scratch = mkdtempSync(path.join(tmpdir(), 'cl-content-'));
    opened = [];
  });

  afterEach(() => {
    rmSync(scratch, { recursive: true, force: true });
  });

  const useRepositories = (repositories: Repositories): void => {
    content = repositories.contentObjects;
    uploads = repositories.objects;
  };

  given(/^the (mock|Postgres) repositories(?: over an unused database client)?$/, (which: string) => {
    // Building the repositories never queries; the client is only held for later calls, which this scenario never makes.
    useRepositories(which === 'mock' ? createRepositories('mock') : createPostgresRepositories({} as unknown as Database));
  });

  then(/^writing "(.*)" to the uploads store should be refused$/, async (key: string) => {
    await expect(uploads.putBytes(key, bytes('no'), 'text/plain')).rejects.toThrow('Invalid object key');
  });

  given('a local content store in a temporary folder and a local uploads store in another', () => {
    content = createLocalObjectStore(path.join(scratch, 'content'));
    uploads = createLocalObjectStore(path.join(scratch, 'objects'));
  });

  given(
    /^the configuration with the gcs driver, uploads bucket "(.*)" and content bucket "(.*)"$/,
    (uploadsBucket: string, contentBucket: string) => {
      source = {
        OBJECT_STORE_DRIVER: 'gcs',
        GCS_CMS_BUCKET: uploadsBucket,
        GCS_CONTENT_BUCKET: contentBucket,
        CONTENT_PUBLIC_BASE_URL: `https://storage.googleapis.com/${contentBucket}/`,
      };
    },
  );

  given(/^a configured (local|gcs) store whose keys must start with "(.*)"$/, async (driver: string, prefix: string) => {
    const assertKey = (key: string): void => {
      if (!key.startsWith(prefix)) throw new Error(`Invalid object key "${key}"`);
    };
    content = await createConfiguredObjectStore(
      driver === 'gcs' ? { driver: 'gcs', bucket: 'content' } : { driver: 'local', dir: path.join(scratch, 'content') },
      { assertKey, openBucket: () => Promise.resolve(fakeGcsBucket(new Map(), {})) },
    );
  });

  then(/^writing "(.*)" to the content store should be refused$/, async (key: string) => {
    await expect(content.putBytes(key, bytes('no'), 'text/plain')).rejects.toThrow('Invalid object key');
  });

  when(/^"(.*)" is written to the content store$/, async (key: string) => {
    await content.putBytes(key, bytes('ok'), 'text/plain');
  });

  when('the content store is built from it', async () => {
    content = await createConfiguredObjectStore(contentConfigOf(loadEnv(source)).storeConfig, {
      openBucket: (name) => {
        opened.push(name);
        return Promise.resolve(fakeGcsBucket(new Map(), {}));
      },
    });
  });

  then(/^the content store should have "(.*)"$/, async (key: string) => {
    expect(await content.exists(key)).toBe(true);
  });

  then(/^the content store should not have "(.*)"$/, async (key: string) => {
    expect(await content.exists(key)).toBe(false);
  });

  then(/^the uploads store should not have "(.*)"$/, async (key: string) => {
    expect(await uploads.exists(key)).toBe(false);
  });

  then('the content store should not be the uploads store', () => {
    expect(content).not.toBe(uploads);
  });

  then(/^the content folder should hold "(.*)"$/, (key: string) => {
    expect(existsSync(path.join(scratch, 'content', key))).toBe(true);
  });

  then(/^the uploads folder should not hold "(.*)"$/, (key: string) => {
    expect(existsSync(path.join(scratch, 'objects', key))).toBe(false);
  });

  then(/^the bucket "(.*)" should have been opened, and no other$/, (bucket: string) => {
    expect(content).toBeDefined();
    expect(opened).toEqual([bucket]);
  });
};

autoBindSteps([loadFeature(featurePath(__dirname, 'content-store.service.feature'))], [steps]);
