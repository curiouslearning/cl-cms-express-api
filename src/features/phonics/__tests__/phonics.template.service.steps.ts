import { autoBindSteps, loadFeature, type StepDefinitions } from 'jest-cucumber';
import { featurePath } from '@test/support/test-app';
import { createMockPhonicsRepository } from '../phonics.repository.mock';
import type { PhonicsRepository } from '../phonics.repository';
import { createPhonicsService, type PhonicsService } from '../phonics.service';
import { createTemplateWords, type TemplateWords } from '../phonics.template';

const steps: StepDefinitions = ({ given, when, then, and }) => {
  let repository: PhonicsRepository;
  let service: PhonicsService;
  let port: TemplateWords;
  let created: 'created' | 'taken';

  beforeEach(() => {
    repository = createMockPhonicsRepository();
    service = createPhonicsService({
      repository,
      languageExists: (code) => Promise.resolve(code === 'en' || code === 'fr'),
      references: { usages: () => Promise.resolve([]) },
    });
    port = createTemplateWords(repository, service);
  });

  given(/^the word "(.*)" exists in "(.*)"$/, async (text: string, languageCode: string) => {
    await service.createWord({ languageCode, text, segments: [], gloss: 'mine' }, '');
  });
  when(
    /^the port creates the word "(.*)" in "(.*)" with the gloss "(.*)" and the tags "(.*)"$/,
    async (text: string, languageCode: string, gloss: string, tags: string) => {
      created = await port.create({ languageCode, text, gloss, tags: tags.split(', ') });
    },
  );
  then('the port should have created it', () => {
    expect(created).toBe('created');
  });
  then('the port should have skipped it', () => {
    expect(created).toBe('taken');
  });
  and(
    /^the words of "(.*)" should be "(.*)" with no segments and no audio and the gloss "(.*)"$/,
    async (languageCode: string, expected: string, gloss: string) => {
      const words = await repository.listWords(languageCode);
      expect(words.map((w) => `${w.text}[${(w.tags ?? []).join(',')}]`).join(', ')).toBe(expected);
      for (const word of words) {
        expect(word.audioKey).toBeNull();
        expect(word.gloss).toBe(word.text === 'cat' ? gloss : word.gloss);
        expect(await repository.findWord(word.id)).toBeDefined();
      }
      expect((await service.listWords(languageCode, '')).every((w) => w.segments.length === 0)).toBe(true);
    },
  );
  then(/^the port should list "(.*)" for "(.*)" and nothing for "(.*)"$/, async (expected: string, code: string, other: string) => {
    expect((await port.list(code)).map((w) => `${w.text}[${w.tags.join(',')}]`).join(', ')).toBe(expected);
    expect(await port.list(other)).toEqual([]);
  });
};

autoBindSteps([loadFeature(featurePath(__dirname, 'phonics.template.service.feature'))], [steps]);
