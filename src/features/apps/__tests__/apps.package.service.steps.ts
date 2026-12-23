import { Readable } from 'node:stream';
import { autoBindSteps, loadFeature, type StepDefinitions } from 'jest-cucumber';
import { featurePath } from '@test/support/test-app';
import { buildZip, createZipScratch, type ZipFixtureEntry } from '@test/support/zip-fixtures';
import type { ZipEntry, ZipReader } from '@/shared/zip/zip-reader';
import { readSchemaFile, SCHEMA_FILE } from '../apps.package';

/** A quoted Gherkin value: `\"` and `\\` stand for `"` and `\`. */
const unescape = (text: string): string => text.replace(/\\(["\\])/g, '$1');
const hexBytes = (hex: string): Buffer => Buffer.from(hex.replace(/ /g, ''), 'hex');

const steps: StepDefinitions = ({ given, when, then, and }) => {
  let scratch: ReturnType<typeof createZipScratch>;
  let zipPath: string;
  let fake: ZipReader | undefined;
  let opened: number;
  let result: unknown;
  let failure: unknown;

  beforeEach(() => {
    scratch = createZipScratch();
    fake = undefined;
    opened = 0;
    result = undefined;
    failure = undefined;
  });

  afterEach(() => {
    scratch.cleanup();
  });

  const writeZip = (entries: ZipFixtureEntry[]): void => {
    zipPath = scratch.write('engine.zip', buildZip(entries));
  };

  /** A reader over one entry, for what a real ZIP writer will not make. */
  const fakeReader = (entry: Partial<ZipEntry>, bytes: Buffer): ZipReader => {
    const full: ZipEntry = { name: SCHEMA_FILE, uncompressedSize: bytes.byteLength, crc32: 0, isEncrypted: false, isSymlink: false, ...entry };
    return {
      entries: () => Promise.resolve([full]),
      openEntry: () => {
        opened += 1;
        return Promise.resolve(Readable.from([bytes]));
      },
      close: () => undefined,
    };
  };

  given(/^an engine ZIP holding "(.*)"$/, (list: string) => {
    writeZip(
      list.split(', ').map((item) => {
        const [name = '', title] = item.split('=');
        return { name, data: title === undefined ? '<p>game</p>' : JSON.stringify({ title }) };
      }),
    );
  });

  // One step for both forms: a Scenario Outline binds a step definition from its first example.
  given(/^an engine ZIP whose content-schema.json is (?:the bytes "(.*)" then )?(?:the text )?"(.*)"$/, (hex: string | undefined, text: string) => {
    const bytes = Buffer.concat([hexBytes(hex ?? ''), Buffer.from(unescape(text))]);
    writeZip([{ name: SCHEMA_FILE, data: new Uint8Array(bytes) }]);
  });

  given(/^a ZIP reader whose content-schema.json says it unpacks to (\d+) bytes$/, (size: string) => {
    fake = fakeReader({ uncompressedSize: Number(size) }, Buffer.from('{}'));
  });

  given(/^a ZIP reader whose content-schema.json says it unpacks to (\d+) bytes but streams (\d+)$/, (size: string, streamed: string) => {
    fake = fakeReader({ uncompressedSize: Number(size) }, Buffer.alloc(Number(streamed), 0x20));
  });

  given(/^a ZIP reader whose content-schema.json is (encrypted|a symlink)$/, (kind: string) => {
    fake = fakeReader(kind === 'encrypted' ? { isEncrypted: true } : { isSymlink: true }, Buffer.from('{}'));
  });

  when('its schema file is read', async () => {
    try {
      const reader = fake;
      result = await readSchemaFile(fake ? 'fake.zip' : zipPath, reader ? () => Promise.resolve(reader) : undefined);
    } catch (error: unknown) {
      failure = error;
    }
  });

  then('there should be no schema file', () => {
    expect(failure).toBeUndefined();
    expect(result).toBeUndefined();
  });

  then(/^the schema file should be the object with the title "(.*)"$/, (title: string) => {
    expect(failure).toBeUndefined();
    expect(result).toEqual({ title });
  });

  then(/^reading should be refused with "(.*)"$/, (reason: string) => {
    expect(failure).toBeInstanceOf(Error);
    expect((failure as Error).message).toContain(reason);
  });

  and('no entry should have been opened', () => {
    expect(opened).toBe(0);
  });
};

autoBindSteps([loadFeature(featurePath(__dirname, 'apps.package.service.feature'))], [steps]);
