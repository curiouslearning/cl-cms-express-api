import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { autoBindSteps, loadFeature, type StepDefinitions } from 'jest-cucumber';
import { DEFAULT_MAX_RESULT_BYTES } from '@/features/mcp';
import { featurePath } from '@test/support/test-app';
import { loadDeveloperSpec, type DeveloperSpec } from '..';

const VALID = (id: string): string =>
  `---\nid: ${id}\ntitle: A document\nversion: 1.0\nupdated: 2026-12-02\n---\n\n**Version 1.0 · 2026-12-02**\n\n- **1.0 — 2026-12-02** — First.\n`;

const steps: StepDefinitions = ({ given, when, then }) => {
  let folder: string | undefined;
  let spec: DeveloperSpec | undefined;
  let failure: unknown;

  afterEach(() => {
    if (folder !== undefined) rmSync(folder, { recursive: true, force: true });
    folder = undefined;
    spec = undefined;
    failure = undefined;
  });

  const load = (dir?: string): void => {
    try {
      spec = dir === undefined ? loadDeveloperSpec() : loadDeveloperSpec(dir);
    } catch (error: unknown) {
      failure = error;
    }
  };

  const loaded = (): DeveloperSpec => {
    if (!spec) throw new Error(`The spec did not load: ${String(failure)}`);
    return spec;
  };

  const tempFolder = (files: Record<string, string>): void => {
    folder = mkdtempSync(path.join(tmpdir(), 'developer-spec-'));
    for (const [name, text] of Object.entries(files)) writeFileSync(path.join(folder, name), text);
  };

  when("the repository's game developer spec is loaded", () => {
    load();
  });

  when('a spec folder that does not exist is loaded', () => {
    load(path.join(tmpdir(), 'developer-spec-does-not-exist'));
  });

  given(/^a spec folder holding only a valid "(.*)"$/, (file: string) => {
    tempFolder({ [file]: VALID(file.replace(/\.md$/, '')) });
  });

  given(/^a spec folder whose "([^"]*)" starts with "([\s\S]*)"$/, (file: string, start: string) => {
    tempFolder({ 'game-developer-spec.md': VALID('game-developer-spec'), [file]: `${start.replace(/\\n/g, '\n')}\n\n# Text\n` });
  });

  given(
    /^a spec folder whose "([^"]*)" has the front matter version "([^"]*)" dated "([^"]*)" and the body "([\s\S]*)"$/,
    (file: string, version: string, updated: string, body: string) => {
      const id = file.replace(/\.md$/, '');
      const text = `---\nid: ${id}\ntitle: A document\nversion: ${version}\nupdated: ${updated}\n---\n\n${body.replace(/\\n/g, '\n')}\n`;
      tempFolder({
        'game-developer-spec.md': VALID('game-developer-spec'),
        'parent-app-contract.md': VALID('parent-app-contract'),
        [file]: text,
      });
    },
  );

  when('the spec folder is loaded', () => {
    load(folder);
  });

  then(/^the documents should be "(.*)"$/, (ids: string) => {
    expect(loaded().documents.map(({ id }) => id)).toEqual(ids.split(', '));
  });

  then(/^the document "(.*)" should have version "(.*)" and the title "(.*)"$/, (id: string, version: string, title: string) => {
    expect(loaded().find(id)).toMatchObject({ version, title });
  });

  then(/^the document "([^"]*)" should have version "([^"]*)"$/, (id: string, version: string) => {
    expect(loaded().find(id)?.version).toBe(version);
  });

  then(/^the main document should be "(.*)"$/, (id: string) => {
    expect(loaded().main.id).toBe(id);
  });

  then(/^each document's size should be its UTF-8 length$/, () => {
    for (const document of loaded().documents) expect(document.bytes).toBe(Buffer.byteLength(document.markdown, 'utf8'));
  });

  then('each document should be smaller than half the default MCP result limit', () => {
    // A tool result carries the text twice (structured content and its JSON text), so a document must fit in half.
    for (const document of loaded().documents) expect({ id: document.id, bytes: document.bytes < DEFAULT_MAX_RESULT_BYTES / 2 }).toEqual({ id: document.id, bytes: true });
  });

  then(/^the summary of "(.*)" under "(.*)" should have the URL "(.*)"$/, (id: string, base: string, url: string) => {
    expect(loaded().summaries(base).find((summary) => summary.id === id)?.url).toBe(url);
  });

  then(/^the document "(.*)" should not be found$/, (id: string) => {
    expect(loaded().find(id)).toBeUndefined();
  });

  let text = '';
  given(/^the repository file "(.*)"$/, (file: string) => {
    text = readFileSync(file, 'utf8');
  });

  then(/^it should mention "(.*)"$/, (words: string) => {
    // Markdown may wrap a sentence over two lines.
    expect(text.replace(/\s+/g, ' ')).toContain(words);
  });

  then(/^loading should fail with a message containing "(.*)"$/, (text: string) => {
    expect(failure).toBeInstanceOf(Error);
    expect((failure as Error).name).toBe('DeveloperSpecLoadError');
    expect((failure as Error).message).toContain(text);
  });
};

autoBindSteps([loadFeature(featurePath(__dirname, 'developer-spec.service.feature'))], [steps]);
