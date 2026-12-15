import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { strToU8, zipSync } from 'fflate';
import { autoBindSteps, loadFeature, type StepDefinitions } from 'jest-cucumber';
import { featurePath } from '@test/support/test-app';
import { readRequirementsFile } from '../requirements.package';

const FILE = { formatVersion: 1, rules: [] };

const steps: StepDefinitions = ({ given, then }) => {
  let directory: string;
  let zipPath: string;

  afterEach(async () => {
    await rm(directory, { recursive: true, force: true });
  });

  given(/^a ZIP holding "(.+)"$/, async (entry: string) => {
    directory = await mkdtemp(path.join(tmpdir(), 'requirements-'));
    zipPath = path.join(directory, 'package.zip');
    await writeFile(zipPath, zipSync({ [entry]: strToU8(JSON.stringify(FILE)), 'index.html': strToU8('<html></html>') }));
  });

  const zipFile = async (zip: Uint8Array): Promise<void> => {
    directory = await mkdtemp(path.join(tmpdir(), 'requirements-'));
    zipPath = path.join(directory, 'package.zip');
    await writeFile(zipPath, zip);
  };

  given(/^a ZIP whose requirements file unpacks to (\d+) MB$/, async (megabytes: string) => {
    await zipFile(zipSync({ 'asset-requirements.json': new Uint8Array(Number(megabytes) * 1024 * 1024).fill(32) }, { level: 9 }));
  });

  given('a ZIP whose requirements file understates its size', async () => {
    // 100 kB stored without packing, with both of the ZIP's size fields saying 10 bytes.
    const zip = zipSync({ 'asset-requirements.json': new Uint8Array(100 * 1024).fill(32) }, { level: 0 });
    const view = new DataView(zip.buffer, zip.byteOffset, zip.byteLength);
    for (let at = 0; at + 4 <= zip.byteLength; at += 1) {
      const signature = view.getUint32(at, true);
      if (signature === 0x04034b50) view.setUint32(at + 22, 10, true); // local header: unpacked size
      if (signature === 0x02014b50) view.setUint32(at + 24, 10, true); // central directory: unpacked size
    }
    await zipFile(zip);
  });

  then(/^reading it should fail with "(.+)"$/, async (text: string) => {
    await expect(readRequirementsFile(zipPath)).rejects.toThrow(text);
  });

  then(/^reading it should find (the file|no file)$/, async (found: string) => {
    expect(await readRequirementsFile(zipPath)).toEqual(found === 'the file' ? FILE : undefined);
  });
};

autoBindSteps([loadFeature(featurePath(__dirname, 'requirements.package.service.feature'))], [steps]);
