import { autoBindSteps, loadFeature, type StepDefinitions } from 'jest-cucumber';
import { captureError, expectErrorNamed } from '@test/support/service-steps';
import { featurePath } from '@test/support/test-app';
import { createMockRegistry } from '../library.registry';
import { createSentencesService, type SentencesService } from '../library.service';

const steps: StepDefinitions = ({ given, when, then }) => {
  let service: SentencesService;
  let registry: ReturnType<typeof createMockRegistry>;
  let thrown: unknown;
  let id = '';

  given(/^the sentence "(.*)" in "(.*)" is referenced by (\d+) contents$/, async (text: string, languageCode: string, n: string) => {
    registry = createMockRegistry({ countReferences: () => Promise.resolve(Number(n)) });
    service = createSentencesService({ repository: registry.repository, languageExists: () => Promise.resolve(true) });
    id = (await service.create({ languageCode, text })).id;
  });

  when(/^I try to delete the sentence "(.*)"$/, async () => {
    thrown = await captureError(() => service.delete(id));
  });
  when(/^I delete the sentence "(.*)"$/, async () => {
    await service.delete(id);
  });

  then(/^a "(.*)" should be raised$/, (name: string) => {
    expectErrorNamed(thrown, name);
  });
  then(/^the sentence "(.*)" in "(.*)" should still exist with a live registry row$/, async () => {
    expect(await registry.repository.sentences.find(id)).toBeDefined();
    expect((await registry.repository.findAsset(id))?.retiredAt).toBeNull();
  });
  then(/^the sentence "(.*)" in "(.*)" should be gone$/, async () => {
    expect(await registry.repository.sentences.find(id)).toBeUndefined();
  });
};

autoBindSteps([loadFeature(featurePath(__dirname, 'library.sentences.service.feature'))], [steps]);
