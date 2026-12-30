import { runInNewContext } from 'node:vm';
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
      drafts: { apps: () => Promise.resolve([]), contents: () => Promise.resolve([]), document: () => Promise.reject(new Error('no draft here')) },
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

  const BOM = String.fromCharCode(0xfeff);
  const expand = (text: string): string => text.replaceAll('{BOM}', BOM).replaceAll('{start}', '');

  then(/^injecting the console bridge into "(.*)" should put it right after "(.*)"$/, (rawHtml: string, rawAnchor: string) => {
    const html = expand(rawHtml);
    const anchor = expand(rawAnchor);
    const out = injectConsoleBridge(html);
    const B = PREVIEW_CONSOLE_BRIDGE;
    if (anchor === '') expect(out.startsWith(B)).toBe(true);
    else expect(out).toContain(anchor + B);
    expect(out.split(B)).toHaveLength(2);
    // Nothing else changes, apart from a new <head></head> around the bridge when the page had none.
    const without = out.replace(B, '');
    expect(without === html || without.replace('<head></head>', '') === html).toBe(true);
  });

  then(/^injecting the console bridge into "(.*)" should put it (?!right after ")(.*)$/, (html: string, where: string) => {
    const out = injectConsoleBridge(html);
    const B = PREVIEW_CONSOLE_BRIDGE;
    const expectations: Record<string, () => void> = {
      'at the very start': () => {
        expect(out.startsWith(B)).toBe(true);
      },
      'right after the head tag': () => {
        expect(out).toContain((/<head\b[^>]*>/i.exec(html)?.[0] ?? '') + B);
      },
      'inside a new head after the html tag': () => {
        expect(out).toContain(`${/<html\b[^>]*>/i.exec(html)?.[0] ?? ''}<head>${B}</head>`);
        expect(out.startsWith('<!DOCTYPE html>')).toBe(true);
      },
      'right after the doctype': () => {
        expect(out.startsWith(`<!doctype html>${B}`)).toBe(true);
      },
      'after the real head tag': () => {
        expect(out).toContain(`<html><head>${B}</head>`);
        expect(out).toContain('<!-- <head> is mentioned here -->');
      },
    };
    const check = expectations[where];
    if (!check) throw new Error(`Unknown placement "${where}"`);
    check();
    expect(out.split(B)).toHaveLength(2);
  });

  let posted: { type?: unknown; level?: unknown; msg?: unknown }[] = [];

  when(/^the console bridge runs in a page that logs "(.*)" and warns about an object$/, (text: string) => {
    posted = [];
    const noop = (..._args: unknown[]): undefined => undefined;
    const fakeConsole = { log: noop, info: noop, warn: noop, error: noop };
    const sandbox = {
      window: {
        parent: { postMessage: (message: { type?: unknown; level?: unknown; msg?: unknown }) => posted.push(message) },
        addEventListener: () => undefined,
      },
      document: { readyState: 'loading', addEventListener: () => undefined },
      console: fakeConsole,
    };
    const script = PREVIEW_CONSOLE_BRIDGE.replace(/^<script>/, '').replace(/<\/script>$/, '');
    runInNewContext(script, sandbox);
    sandbox.console.log(text);
    sandbox.console.warn({ big: 'x'.repeat(2000) });
  });

  then(/^the parent should receive "(.*)" messages with levels "(.*)"$/, (type: string, levels: string) => {
    expect(posted.map((m) => m.type)).toEqual(posted.map(() => type));
    expect(posted.map((m) => m.level).join(', ')).toBe(levels);
  });

  then(/^every message should have a string msg of at most (\d+) characters$/, (max: string) => {
    for (const message of posted) {
      expect(typeof message.msg).toBe('string');
      expect(String(message.msg).length).toBeLessThanOrEqual(Number(max));
    }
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
