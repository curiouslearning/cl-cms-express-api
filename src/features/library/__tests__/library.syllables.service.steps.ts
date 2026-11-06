import { autoBindSteps, loadFeature, type StepDefinitions } from 'jest-cucumber';
import { captureError, expectErrorNamed } from '@test/support/service-steps';
import { featurePath } from '@test/support/test-app';
import { createMockRegistry } from '../library.registry';
import { createSyllablesService, type SyllablesService } from '../library.service';

const steps: StepDefinitions = ({ given, when, then }) => {
  let service: SyllablesService;
  let registry: ReturnType<typeof createMockRegistry>;
  let thrown: unknown;
  let id = '';

  given(/^the syllable "(.*)" in "(.*)" is referenced by (\d+) contents$/, async (text: string, languageCode: string, n: string) => {
    registry = createMockRegistry({ countReferences: () => Promise.resolve(Number(n)) });
    service = createSyllablesService({ repository: registry.repository, languageExists: () => Promise.resolve(true) });
    id = (await service.create({ languageCode, text })).id;
  });

  when(/^I try to delete the syllable "(.*)"$/, async () => {
    thrown = await captureError(() => service.delete(id));
  });
  when(/^I delete the syllable "(.*)"$/, async () => {
    await service.delete(id);
  });

  then(/^a "(.*)" should be raised$/, (name: string) => {
    expectErrorNamed(thrown, name);
  });
  then(/^the syllable "(.*)" in "(.*)" should still exist with a live registry row$/, async () => {
    expect(await registry.repository.syllables.find(id)).toBeDefined();
    expect((await registry.repository.findAsset(id))?.retiredAt).toBeNull();
  });
  then(/^the syllable "(.*)" in "(.*)" should be gone$/, async () => {
    expect(await registry.repository.syllables.find(id)).toBeUndefined();
  });
};

autoBindSteps([loadFeature(featurePath(__dirname, 'library.syllables.service.feature'))], [steps]);
