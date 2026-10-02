import { strToU8, zipSync, type Zippable } from 'fflate';
import { autoBindSteps, loadFeature, type StepDefinitions } from 'jest-cucumber';
import { featurePath } from '@test/support/test-app';
import { createMockContentItemsRepository } from '@/features/content-items';
import { createMockEnginesRepository } from '@/features/engines';
import { createMockLanguagesRepository } from '@/features/languages';
import { createMemoryObjectStore } from '@/shared/storage/object-store';
import { extractPackage, type ExtractedPackage } from '../previews.extract';
import { injectConsoleBridge, PREVIEW_CONSOLE_BRIDGE } from '../previews.html';
import { createMockPreviewsRepository } from '../previews.repository.mock';
import { createPreviewsService, entryQueryFor, type PreviewsService } from '../previews.service';

const steps: StepDefinitions = ({ given, when, then }) => {
  let clock: Date;
  let service: PreviewsService;
  let token: string;
  let zip: Uint8Array;
  let extracted: ExtractedPackage | undefined;
  let refused: unknown;

  beforeEach(() => {
    clock = new Date();
    extracted = undefined;
    refused = undefined;
    service = createPreviewsService({
      repository: createMockPreviewsRepository(),
      contentItems: createMockContentItemsRepository(),
      engines: createMockEnginesRepository(),
      languages: createMockLanguagesRepository(),
      objects: createMemoryObjectStore(),
      now: () => clock,
    });
  });

  given(/^a preview created at "(.*)"$/, async (iso: string) => {
    clock = new Date(iso);
    token = (await service.create('c0000000-0000-4000-8000-000000000003', 'production')).token;
  });

  then(/^its token should be valid at "(.*)"$/, async (iso: string) => {
    clock = new Date(iso);
    expect(await service.find(token)).toBeDefined();
  });

  then(/^its token should not be valid at "(.*)"$/, async (iso: string) => {
    clock = new Date(iso);
    expect(await service.find(token)).toBeUndefined();
  });

  then(
    /^the entry query for "(.*)" with language "(.*)" and book "(.*)" should be "(.*)"$/,
    (template: string, lang: string, book: string, query: string) => {
      expect(entryQueryFor(template, lang, book)).toBe(query);
    },
  );

  given(/^a package whose files inflate to (\d+) bytes$/, (size: string) => {
    zip = zipSync({ 'index.html': new Uint8Array(Number(size)) });
  });

  given(/^a package with the files "(.*)", "(.*)" and "(.*)"$/, (...names: string[]) => {
    const files: Zippable = {};
    for (const name of names) files[name] = strToU8(name);
    zip = zipSync(files);
  });

  when(/^it is extracted with a limit of (\d+) bytes$/, (limit: string) => {
    try {
      extracted = extractPackage([zip], { maxBytes: Number(limit), maxFiles: 100 });
    } catch (error: unknown) {
      refused = error;
    }
  });

  when('it is extracted', () => {
    extracted = extractPackage([zip]);
  });

  then(/^injecting the console bridge into "(.*)" should put it (right after the head tag|at the very start)$/, (html: string, where: string) => {
    const out = injectConsoleBridge(html);
    if (where === 'at the very start') {
      expect(out.startsWith(PREVIEW_CONSOLE_BRIDGE)).toBe(true);
    } else {
      const head = /<head\b[^>]*>/i.exec(html)?.[0] ?? '';
      expect(out).toContain(head + PREVIEW_CONSOLE_BRIDGE);
    }
    expect(out.split(PREVIEW_CONSOLE_BRIDGE)).toHaveLength(2);
  });

  then('the extraction should be refused as too large', () => {
    expect(extracted).toBeUndefined();
    expect(refused).toBeInstanceOf(Error);
    expect((refused as Error).message).toContain('too large');
  });

  then(/^the extracted files should be "(.*)"$/, (list: string) => {
    expect([...(extracted?.files.keys() ?? [])].sort().join(', ')).toBe(list);
  });
};

autoBindSteps([loadFeature(featurePath(__dirname, 'previews.service.feature'))], [steps]);
