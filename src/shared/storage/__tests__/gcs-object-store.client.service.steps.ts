import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { Storage } from '@google-cloud/storage';
import { autoBindSteps, loadFeature, type StepDefinitions } from 'jest-cucumber';
import { installFakeGcsTransport, type FakeGcsTransport } from '@test/support/fake-gcs-transport';
import { featurePath } from '@test/support/test-app';
import { createGcsObjectStore } from '../gcs-object-store';
import type { ObjectStore, PutResult } from '../object-store';

const BUCKET = 'cms-files';

const steps: StepDefinitions = ({ given, when, then }) => {
  let gcs: FakeGcsTransport;
  let store: ObjectStore;
  let put: PutResult | undefined;
  let scratch: string | undefined;

  afterEach(() => {
    if (scratch) rmSync(scratch, { recursive: true, force: true });
    scratch = undefined;
  });

  given('a GCS object store on the real client over a fake GCS transport', () => {
    // A custom apiEndpoint makes the client skip authentication: no credentials are looked up.
    const storage = new Storage({
      apiEndpoint: 'http://gcs.invalid',
      projectId: 'test',
    });
    gcs = installFakeGcsTransport(storage);
    store = createGcsObjectStore(storage.bucket(BUCKET));
    put = undefined;
  });

  given('the transport leaves the MD5 out of upload responses', () => {
    gcs.options.omitMd5 = true;
  });

  when(/^I put the bytes "(.*)" as "(.*)" with the type "(.*)"$/, async (text: string, key: string, type: string) => {
    put = await store.putBytes(key, new TextEncoder().encode(text), type);
  });

  when(
    /^I put a temporary file holding "(.*)" as "(.*)" with the type "(.*)"$/,
    async (text: string, key: string, type: string) => {
      scratch = mkdtempSync(path.join(tmpdir(), 'cl-gcs-client-test-'));
      const file = path.join(scratch, 'upload');
      writeFileSync(file, text);
      put = await store.putFile(key, file, type);
    },
  );

  then(/^the put should report (\d+) bytes and the checksum "(.*)"$/, (size: string, checksum: string) => {
    expect(put).toEqual({ size: Number(size), checksum });
  });

  then(
    /^the transport should hold "(.*)" as "(.*)" typed "(.*)", sent as one multipart upload$/,
    (key: string, text: string, type: string) => {
      const object = gcs.objects.get(`${BUCKET}/${key}`);
      expect({
        text: object?.bytes.toString(),
        type: object?.contentType,
        uploadType: object?.uploadType,
      }).toEqual({
        text,
        type,
        uploadType: 'multipart',
      });
    },
  );

  then(
    /^putting the bytes "(.*)" as "(.*)" should fail with "(.*)"$/,
    async (text: string, key: string, message: string) => {
      await expect(store.putBytes(key, new TextEncoder().encode(text), 'audio/mpeg')).rejects.toThrow(message);
    },
  );
};

autoBindSteps([loadFeature(featurePath(__dirname, 'gcs-object-store.client.service.feature'))], [steps]);
