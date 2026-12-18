import fs from 'node:fs';
import type { Readable } from 'node:stream';
import { crc32 } from 'node:zlib';
import { autoBindSteps, loadFeature, type StepDefinitions } from 'jest-cucumber';
import { captureError } from '@test/support/service-steps';
import { featurePath } from '@test/support/test-app';
import { buildZip, createZipScratch, markEncrypted, patchBytes, type ZipFixtureEntry } from '@test/support/zip-fixtures';
import { openZip, ZipEntryError, ZipReadError, type ZipEntry, type ZipReader } from '../zip-reader';

const readAll = async (stream: Readable): Promise<string> => {
  const chunks: Buffer[] = [];
  for await (const chunk of stream) chunks.push(chunk as Buffer);
  return Buffer.concat(chunks).toString('utf8');
};

type OpenCallback = (error: NodeJS.ErrnoException | null, fd: number) => void;

/**
 * The descriptors opened on the file `file()` names and every descriptor closed, seen through `fs` itself: yauzl 3.4.0
 * opens the ZIP with `fs.open(path, 'r', callback)` and closes it with `fs.close(fd, callback)`. No path of the
 * operating system is read, so the check runs on any system (Git Issue #73; it read `/proc/self/fd` before).
 */
const watchDescriptors = (file: () => string) => {
  const opened: number[] = [];
  const closed: number[] = [];
  const realOpen = fs.open;
  const realClose = fs.close;
  const open = jest.spyOn(fs, 'open').mockImplementation((...args: unknown[]) => {
    const callback = args.pop() as OpenCallback;
    const watched: OpenCallback = (error, fd) => {
      if (!error && args[0] === file()) opened.push(fd);
      callback(error, fd);
    };
    Reflect.apply(realOpen, fs, [...args, watched]);
  });
  const close = jest.spyOn(fs, 'close').mockImplementation((fd: number, ...rest: unknown[]) => {
    closed.push(fd);
    Reflect.apply(realClose, fs, [fd, ...rest]);
  });
  return {
    opened,
    closed,
    restore: () => {
      open.mockRestore();
      close.mockRestore();
    },
  };
};

const steps: StepDefinitions = ({ given, when, then }) => {
  let scratch: ReturnType<typeof createZipScratch>;
  let zipFile: string;
  let fixture: ZipFixtureEntry[];
  let reader: ZipReader | undefined;
  let entries: ZipEntry[];
  let failure: unknown;
  let descriptors: ReturnType<typeof watchDescriptors>;

  beforeEach(() => {
    descriptors = watchDescriptors(() => zipFile);
    scratch = createZipScratch();
    fixture = [];
    reader = undefined;
    entries = [];
    failure = undefined;
  });

  afterEach(() => {
    reader?.close();
    scratch.cleanup();
    descriptors.restore();
  });

  const writeZip = (bytes: Uint8Array): void => {
    zipFile = scratch.write('upload.zip', bytes);
  };
  const entry = (name: string): ZipEntry => {
    const found = entries.find((e) => e.name === name);
    if (!found) throw new Error(`No entry "${name}"`);
    return found;
  };
  const open = async (): Promise<ZipReader> => {
    reader = await openZip(zipFile);
    return reader;
  };

  given('a ZIP with the entries:', (rows: Record<string, string>[]) => {
    fixture = rows.map((row) => ({ name: row['name'] ?? '', data: row['data'] ?? '' }));
    writeZip(buildZip(fixture));
  });

  given(/^a ZIP with a symbolic link "(.*)" to "(.*)" and a file "(.*)"$/, (link: string, target: string, file: string) => {
    writeZip(buildZip([{ name: link, data: target, symlink: true }, { name: file, data: 'target' }]));
  });

  given(/^a ZIP with an entry named "(.*)" written as "(.*)"$/, (name: string, placeholder: string) => {
    writeZip(buildZip([{ name: 'ok.txt', data: 'ok' }, { name, placeholder, data: 'x' }]));
  });

  given(/^a stored ZIP whose entry "(.*)" holds "(.*)" corrupted to "(.*)"$/, (name: string, data: string, corrupted: string) => {
    writeZip(patchBytes(buildZip([{ name, data }], { level: 0 }), data, corrupted));
  });

  given(/^an encrypted ZIP with the entry "(.*)"$/, (name: string) => {
    writeZip(markEncrypted(buildZip([{ name, data: 'secret secret secret' }])));
  });

  given('a ZIP cut in half', () => {
    const zip = buildZip([{ name: 'a.txt', data: 'a'.repeat(200) }]);
    writeZip(zip.slice(0, Math.floor(zip.length / 2)));
  });

  when('I open the ZIP and list its entries', async () => {
    failure = await captureError(async () => {
      entries = await (await open()).entries();
    });
  });

  when('I open the ZIP', async () => {
    failure = await captureError(open);
  });

  when(/^I stream "(.*)" to the end and close the reader$/, async (name: string) => {
    if (!reader) throw new Error('No reader');
    await readAll(await reader.openEntry(entry(name)));
    reader.close();
  });

  then('the entries should be, in order:', (rows: Record<string, string>[]) => {
    expect(failure).toBeUndefined();
    expect(entries.map((e) => ({ name: e.name, size: String(e.uncompressedSize) }))).toEqual(rows);
  });

  then("each entry's CRC32 should match its data", () => {
    for (const item of fixture) {
      expect(entry(item.name).crc32).toBe(crc32(String(item.data)));
    }
  });

  then('streaming each file entry should give its exact bytes', async () => {
    if (!reader) throw new Error('No reader');
    for (const item of fixture.filter((f) => !f.name.endsWith('/'))) {
      expect(await readAll(await reader.openEntry(entry(item.name)))).toBe(item.data);
    }
  });

  then(/^opening "(.*)" and "(.*)" at once should give "(.*)" and "(.*)"$/, async (a: string, b: string, dataA: string, dataB: string) => {
    if (!reader) throw new Error('No reader');
    const [streamA, streamB] = await Promise.all([reader.openEntry(entry(a)), reader.openEntry(entry(b))]);
    expect(await Promise.all([readAll(streamA), readAll(streamB)])).toEqual([dataA, dataB]);
  });

  then(/^the entry "(.*)" should be a symbolic link$/, (name: string) => {
    expect(entry(name).isSymlink).toBe(true);
  });

  then(/^the entry "(.*)" should not be a symbolic link$/, (name: string) => {
    expect(entry(name).isSymlink).toBe(false);
  });

  then(/^the entry "(.*)" should be encrypted$/, (name: string) => {
    expect(entry(name).isEncrypted).toBe(true);
  });

  then(/^the reader should refuse the entry "(.*)" because "(.*)"$/, (name: string, reason: string) => {
    expect(failure).toBeInstanceOf(ZipEntryError);
    expect(failure).toMatchObject({ entryName: name, reason });
  });

  then(/^streaming "(.*)" should fail with a read error naming "(.*)" as a checksum error$/, async (name: string, named: string) => {
    if (!reader) throw new Error('No reader');
    const stream = await reader.openEntry(entry(name));
    const error = await captureError(() => readAll(stream));
    expect(error).toBeInstanceOf(ZipReadError);
    expect(error).toMatchObject({ entryName: named, reason: 'checksum' });
  });

  then(/^streaming "(.*)" should fail with a read error naming "(.*)"$/, async (name: string, named: string) => {
    if (!reader) throw new Error('No reader');
    const current = reader;
    const error = await captureError(async () => readAll(await current.openEntry(entry(name))));
    expect(error).toBeInstanceOf(ZipReadError);
    expect(error).toMatchObject({ entryName: named });
  });

  then('the reader should fail with a read error', () => {
    expect(failure).toBeInstanceOf(ZipReadError);
    expect((failure as Error).message).toMatch(/cannot be read/);
  });

  then('the ZIP file should no longer be open', async () => {
    // Exactly one descriptor on the ZIP, so the check can't pass without having seen the reader open it.
    expect(descriptors.opened).toHaveLength(1);
    const [descriptor = -1] = descriptors.opened;
    // The reader closes the file once its last entry stream has ended, which can be a moment after close().
    for (let attempt = 0; attempt < 50 && !descriptors.closed.includes(descriptor); attempt += 1) {
      await new Promise((resolve) => setTimeout(resolve, 10));
    }
    expect(descriptors.closed).toContain(descriptor);
  });
};

autoBindSteps([loadFeature(featurePath(__dirname, 'zip-reader.service.feature'))], [steps]);
