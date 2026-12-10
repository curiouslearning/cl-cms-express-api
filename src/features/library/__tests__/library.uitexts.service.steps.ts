import { autoBindSteps, loadFeature, type StepDefinitions } from 'jest-cucumber';
import { captureError, expectErrorNamed } from '@test/support/service-steps';
import { featurePath } from '@test/support/test-app';
import type { AssetRegistryWriter } from '@/shared/data/asset-registry';
import { createMockUnitOfWork, type UnitHandle } from '@/shared/data/unit-of-work';
import { createMockRegistry } from '../library.registry';
import type { UiText, UiTextExport, UiTextImport } from '../library.types';
import { createUiTextsService, type UiTextLanguage, type UiTextsService } from '../library.uitexts.service';

const steps: StepDefinitions = ({ given, when, then }) => {
  let service: UiTextsService;
  let thrown: unknown;
  let report: UiTextImport;
  let file: UiTextExport;
  let approved: UiText;
  let updatedBefore = '';
  let clock = Date.parse('2026-12-10T08:00:00.000Z');

  const translationOf = async (uiKey: string, languageCode: string): Promise<UiText> => {
    const found = (await service.list(languageCode)).find((t) => t.uiKey === uiKey);
    if (!found) throw new Error(`No "${languageCode}" UI text "${uiKey}"`);
    return found;
  };
  const translate = (uiKey: string, languageCode: string, text: string): Promise<UiText> => service.create({ languageCode, uiKey, text });
  const importFile = async (json: string): Promise<void> => {
    report = await service.importSource({ strings: JSON.parse(json) as Record<string, string> });
  };

  given(/^a UI text service with the languages "([^"]*)", where "([^"]*)" is retired and "([^"]*)" is a draft$/, (codes: string, retired: string, draft: string) => {
    const statusOf = (code: string): string => (code === retired ? 'retired' : code === draft ? 'draft' : 'active');
    const languages: UiTextLanguage[] = codes.split(', ').map((code) => ({ code, displayName: code.toUpperCase(), status: statusOf(code) }));
    const exists = (code: string): Promise<boolean> => Promise.resolve(languages.some((language) => language.code === code));
    const registry = createMockRegistry({ languageExists: exists });
    service = createUiTextsService({
      repository: registry.repository,
      languageExists: exists,
      listLanguages: () => Promise.resolve(languages),
      unitOfWork: createMockUnitOfWork(),
      registry: registry.writer as unknown as AssetRegistryWriter<UnitHandle>,
      now: () => new Date((clock += 60_000)),
    });
    thrown = undefined;
  });

  // jest-cucumber matches a step by its text whatever its keyword: this one serves "Given" and "When".
  given(/^the English file is imported:$/, importFile);

  given(/^"([^"]*)" is translated into "([^"]*)" as "([^"]*)" and approved$/, async (uiKey: string, languageCode: string, text: string) => {
    await service.approve((await translate(uiKey, languageCode, text)).id, 'editor@example.org');
  });
  given(/^"([^"]*)" is translated into "([^"]*)" as "([^"]*)"$/, async (uiKey: string, languageCode: string, text: string) => {
    await translate(uiKey, languageCode, text);
  });
  given(/^the English string "([^"]*)" "([^"]*)" is added by hand$/, async (uiKey: string, text: string) => {
    await translate(uiKey, 'en', text);
  });

  when(/^I translate "([^"]*)" into "([^"]*)" as "([^"]*)"$/, async (uiKey: string, languageCode: string, text: string) => {
    await translate(uiKey, languageCode, text);
  });
  when(/^I try to translate "([^"]*)" into "([^"]*)" as "([^"]*)"$/, async (uiKey: string, languageCode: string, text: string) => {
    thrown = await captureError(() => translate(uiKey, languageCode, text));
  });
  when(/^I approve the "([^"]*)" translation of "([^"]*)" as "([^"]*)"$/, async (languageCode: string, uiKey: string, approver: string) => {
    const before = await translationOf(uiKey, languageCode);
    updatedBefore = before.updatedAt;
    approved = await service.approve(before.id, approver);
  });
  when(/^I try to approve the English of "([^"]*)"$/, async (uiKey: string) => {
    const english = await translationOf(uiKey, 'en');
    thrown = await captureError(() => service.approve(english.id, 'editor@example.org'));
  });
  when(/^I reword the "([^"]*)" translation of "([^"]*)" as "([^"]*)"$/, async (languageCode: string, uiKey: string, text: string) => {
    await service.update((await translationOf(uiKey, languageCode)).id, { text });
  });
  when(/^I export the "([^"]*)" file$/, async (languageCode: string) => {
    file = await service.exportFile(languageCode);
  });

  then(/^the "([^"]*)" translation of "([^"]*)" should be "([^"]*)"$/, async (languageCode: string, uiKey: string, state: string) => {
    expect((await translationOf(uiKey, languageCode)).state).toBe(state);
  });
  then(/^it should record the approver "([^"]*)" and the English "([^"]*)"$/, (approver: string, english: string) => {
    expect(approved.approvedBy).toBe(approver);
    expect(approved.approvedAt).not.toBeNull();
    expect(approved.sourceText).toBe(english);
  });
  then(/^the "([^"]*)" translation of "([^"]*)" should have kept its update time$/, async (languageCode: string, uiKey: string) => {
    const after = await translationOf(uiKey, languageCode);
    expect(after.state).toBe('approved');
    expect(after.updatedAt).toBe(updatedBefore);
  });
  then(/^a "([^"]*)" should be raised saying "([^"]*)"$/, (name: string, problem: string) => {
    expectErrorNamed(thrown, name);
    expect((thrown as Error).message).toContain(problem);
  });
  then(/^the import should report (\d+) new, (\d+) changed, (\d+) unchanged, and "([^"]*)" not in the file$/, (added: string, changed: string, unchanged: string, kept: string) => {
    expect(report.added).toHaveLength(Number(added));
    expect(report.changed).toHaveLength(Number(changed));
    expect(report.unchanged).toBe(Number(unchanged));
    expect(report.notInFile.map((item) => item.uiKey)).toEqual([kept]);
  });
  then(/^the English keys should be "([^"]*)"$/, async (keys: string) => {
    expect((await service.list('en')).map((t) => t.uiKey).join(', ')).toBe(keys);
  });
  then(/^the audit should list "([^"]*)" for (\d+) English strings$/, async (codes: string, total: string) => {
    const audit = await service.audit();
    expect(audit.total).toBe(Number(total));
    expect(audit.languages.map((language) => language.languageCode).join(', ')).toBe(codes);
  });
  then(
    /^the audit should count for "([^"]*)": (\d+) missing, (\d+) draft, (\d+) out of date, (\d+) approved$/,
    async (languageCode: string, missing: string, draft: string, outOfDate: string, approvedCount: string) => {
      const entry = (await service.audit()).languages.find((language) => language.languageCode === languageCode);
      expect(entry?.counts).toEqual({ missing: Number(missing), draft: Number(draft), outOfDate: Number(outOfDate), approved: Number(approvedCount) });
    },
  );
  then(/^the file should be "([^"]*)", reading:$/, (fileName: string, text: string) => {
    expect(file.fileName).toBe(fileName);
    expect(file.text).toBe(`${text}\n`);
  });
};

autoBindSteps([loadFeature(featurePath(__dirname, 'library.uitexts.service.feature'))], [steps]);
