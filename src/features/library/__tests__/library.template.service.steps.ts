import { autoBindSteps, loadFeature, type StepDefinitions } from 'jest-cucumber';
import { featurePath } from '@test/support/test-app';
import { createMockRegistry } from '../library.registry';
import { createSentencesService, type SentencesService } from '../library.service';
import { createTemplateSentences, type TemplateSentences } from '../library.template';

const steps: StepDefinitions = ({ given, when, then, and }) => {
  let registry: ReturnType<typeof createMockRegistry>;
  let service: SentencesService;
  let port: TemplateSentences;
  let created: 'created' | 'taken';

  beforeEach(() => {
    registry = createMockRegistry();
    service = createSentencesService({ repository: registry.repository, languageExists: () => Promise.resolve(true) });
    port = createTemplateSentences(service);
  });

  given(/^the sentence "(.*)" exists in "(.*)"$/, async (text: string, languageCode: string) => {
    await service.create({ languageCode, text, gloss: 'mine' });
  });
  when(/^the sentence "(.*)" in "(.*)" is deleted$/, async (text: string, languageCode: string) => {
    const found = (await service.list(languageCode)).find((s) => s.text === text);
    if (found) await service.delete(found.id);
  });
  when(
    /^the port creates the sentence "(.*)" in "(.*)" with the gloss "(.*)"$/,
    async (text: string, languageCode: string, gloss: string) => {
      created = await port.create({ languageCode, text, gloss });
    },
  );
  then('the port should have created it', () => {
    expect(created).toBe('created');
  });
  then('the port should have skipped it', () => {
    expect(created).toBe('taken');
  });
  and(/^"(.*)" should hold 1 live sentence with no audio and the gloss "(.*)"$/, async (languageCode: string, gloss: string) => {
    const sentences = await service.list(languageCode);
    expect(sentences).toHaveLength(1);
    expect(sentences[0]?.hasAudio).toBe(false);
    expect(sentences[0]?.gloss).toBe(gloss);
    expect((await registry.repository.countLive([languageCode])).get(languageCode)).toEqual({ sentence: 1 });
  });
  then(/^the port should list "(.*)" for "(.*)" and nothing for "(.*)"$/, async (expected: string, code: string, other: string) => {
    expect((await port.list(code)).map((s) => s.text).join(', ')).toBe(expected);
    expect(await port.list(other)).toEqual([]);
  });
};

autoBindSteps([loadFeature(featurePath(__dirname, 'library.template.service.feature'))], [steps]);
