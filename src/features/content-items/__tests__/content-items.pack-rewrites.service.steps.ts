import { readdirSync, readFileSync, statSync } from 'node:fs';
import path from 'node:path';
import { autoBindSteps, loadFeature, type StepDefinitions } from 'jest-cucumber';
import { featurePath } from '@test/support/test-app';
import {
  findIndexHtml,
  isPublicPathCandidate,
  PACK_PATCH_VERSION,
  rewritePackFile,
} from '../content-items.pack-rewrites';

const listFiles = (root: string): string[] =>
  (readdirSync(root, { recursive: true }) as string[])
    .map((p) => p.split(path.sep).join('/'))
    .filter((p) => statSync(path.join(root, p)).isFile());

const steps: StepDefinitions = ({ given, then }) => {
  let folder: string;
  let stored: Map<string, { bytes: Uint8Array; rewritten: boolean }>;

  given(/^the golden pack "(.*)"$/, (relative: string) => {
    folder = path.join(__dirname, relative);
    const input = path.join(folder, 'input');
    const paths = listFiles(input);
    const indexRel = findIndexHtml(paths) ?? '';
    stored = new Map(
      paths.map((p) => {
        const original = new Uint8Array(readFileSync(path.join(input, p)));
        const rewritten = rewritePackFile(p, indexRel, original);
        return [p, { bytes: rewritten ?? original, rewritten: rewritten !== undefined }];
      }),
    );
  });

  then(/^the stored bytes of "(.*)" should equal the POC's expected file$/, (file: string) => {
    const expected = readFileSync(path.join(folder, 'expected', file));
    expect(Buffer.from(stored.get(file)?.bytes ?? new Uint8Array()).equals(expected)).toBe(true);
  });

  then(/^"(.*)" should be (rewritten|unchanged)$/, (file: string, how: string) => {
    expect(stored.get(file)?.rewritten).toBe(how === 'rewritten');
  });

  then(/^the entry page of "(.*)" should be "(.*)"$/, (list: string, entry: string) => {
    expect(findIndexHtml(list.split(', ')) ?? '').toBe(entry);
  });

  then(/^"(.*)" should (be|not be) a public path candidate$/, (file: string, be: string) => {
    expect(isPublicPathCandidate(file)).toBe(be === 'be');
  });

  then(/^the pack patch version should be "(.*)"$/, (version: string) => {
    expect(PACK_PATCH_VERSION).toBe(version);
  });

  then(/^rewriting "(.*)" holding "(.*)" as the entry page should give "(.*)"$/, (file: string, text: string, out: string) => {
    const result = rewritePackFile(file, file, Buffer.from(text));
    expect(result && Buffer.from(result).toString('utf8')).toBe(out);
  });

  then(/^rewriting "(.*)" holding "(.*)" should keep the ZIP's bytes$/, (file: string, text: string) => {
    expect(rewritePackFile(file, 'index.html', Buffer.from(text))).toBeUndefined();
  });
};

autoBindSteps([loadFeature(featurePath(__dirname, 'content-items.pack-rewrites.service.feature'))], [steps]);
