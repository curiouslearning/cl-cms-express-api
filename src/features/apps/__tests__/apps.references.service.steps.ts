import { createHash } from 'node:crypto';
import { autoBindSteps, loadFeature, type StepDefinitions } from 'jest-cucumber';
import { featurePath } from '@test/support/test-app';
import type { Definition, ReferenceKind } from '../apps.definition';
import {
  collectReferences,
  holdsReferences,
  referenceKeyOf,
  resolveReferences,
  type FoundReference,
  type ProjectedReference,
  type ProjectReferences,
  type Resolution,
} from '../apps.references';
import { definitionDocument, parseDefinition } from './definition.helpers';

type Row = { type: string; id: string; text: string };

const steps: StepDefinitions = ({ given, when, then }) => {
  let input: Record<string, unknown>;
  let document: Record<string, unknown>;
  let original: string;
  let found: FoundReference[];
  let resolution: Resolution;
  let again: Resolution;
  let reversed = false;
  let known: Map<string, Row[]>;

  const definition = (): Definition => parseDefinition(input);

  /** A stub phonics port: a projection per known item, with an origin-relative audio URL (empty base). */
  const project: ProjectReferences = (languageCode, refs, base) => {
    const out = new Map<string, ProjectedReference>();
    for (const ref of refs) {
      const own = known.get(languageCode)?.find((r) => r.type === ref.type && r.id === ref.id);
      const elsewhere = [...known.values()].flat().some((r) => r.type === ref.type && r.id === ref.id);
      if (!own) {
        out.set(referenceKeyOf(ref), { problem: elsewhere ? 'wrong-language' : 'not-found' });
        continue;
      }
      const projection: Record<string, unknown> = { type: own.type, id: own.id, text: own.text, audioUrl: `${base}/api/public/${own.id}/audio` };
      out.set(referenceKeyOf(ref), {
        projection: reversed ? Object.fromEntries(Object.entries(projection).reverse()) : projection,
      });
    }
    return Promise.resolve(out);
  };

  beforeEach(() => {
    known = new Map();
    reversed = false;
  });

  given('a definition whose root has the fields:', (json: string) => {
    input = definitionDocument(JSON.parse(json) as unknown[]);
  });

  given('the named definitions:', (json: string) => {
    input['definitions'] = JSON.parse(json) as unknown;
  });

  given(/^the phonics port knows in "(.*)":$/, (lang: string, rows: Row[]) => {
    known.set(lang, rows);
  });

  given('the document:', (json: string) => {
    document = JSON.parse(json) as Record<string, unknown>;
    original = JSON.stringify(document);
  });

  when('I collect its references', () => {
    found = collectReferences(definition(), document);
  });

  then('the references should be:', (rows: { path: string; type: ReferenceKind; id: string }[]) => {
    expect(found).toEqual(rows);
  });

  when(/^I resolve it in "(.*)" with the base "(.*)"$/, async (lang: string, base: string) => {
    resolution = await resolveReferences(definition(), document, lang, base, project);
  });

  when(/^I resolve it again in "(.*)" with the base "(.*)" and the projection keys reversed$/, async (lang: string, base: string) => {
    reversed = true;
    again = await resolveReferences(definition(), document, lang, base, project);
  });

  const ok = (r: Resolution): Extract<Resolution, { ok: true }> => {
    if (!r.ok) throw new Error(`Expected an ok resolution, got ${JSON.stringify(r.issues)}`);
    return r;
  };

  then(/^the resolution should be ok with (\d+) reference rows?$/, (n: string) => {
    expect(ok(resolution).references).toHaveLength(Number(n));
    expect(ok(resolution).hasReferences).toBe(Number(n) > 0);
  });

  then('the resolved document should be exactly:', (json: string) => {
    expect(JSON.stringify(ok(resolution).resolved)).toBe(json.trim());
  });

  then('the resolved document should be null', () => {
    expect(ok(resolution).resolved).toBeNull();
  });

  then('the authoring document should be unchanged', () => {
    expect(JSON.stringify(document)).toBe(original);
  });

  then('both resolutions should have the same fingerprints', () => {
    expect(ok(again).references.map((r) => r.fingerprint)).toEqual(ok(resolution).references.map((r) => r.fingerprint));
    expect(JSON.stringify(ok(again).resolved)).not.toBe(JSON.stringify(ok(resolution).resolved));
  });

  then('the fingerprint should be the SHA-256 of the canonical projection with origin-relative URLs', () => {
    const canonical = JSON.stringify({ audioUrl: '/api/public/g1/audio', id: 'g1', text: 'a', type: 'grapheme' });
    expect(ok(resolution).references[0]?.fingerprint).toBe(createHash('sha256').update(canonical).digest('hex'));
  });

  then('the resolution should have the issues:', (rows: { path: string; code: string }[]) => {
    if (resolution.ok) throw new Error('Expected issues');
    expect(resolution.issues.map(({ path, code }) => ({ path, code }))).toEqual(rows);
    for (const issue of resolution.issues) expect(issue.message).toContain(issue.path === '/letter' ? '"en"' : 'There is no');
  });

  then(/^the document should hold (no )?references$/, (no: string | undefined) => {
    expect(holdsReferences(definition(), document)).toBe(no === undefined);
  });
};

autoBindSteps([loadFeature(featurePath(__dirname, 'apps.references.service.feature'))], [steps]);
