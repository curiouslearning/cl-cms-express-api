import { autoBindSteps, loadFeature, type StepDefinitions } from 'jest-cucumber';
import { featurePath } from '@test/support/test-app';
import { createMockContentItemsRepository } from '@/features/content-items';
import { createMockEnginesRepository } from '@/features/engines';
import { createMockLanguagesRepository } from '@/features/languages';
import { createMockPreviewsRepository } from '../previews.repository.mock';
import { createPreviewsService, entryQueryFor, type PreviewsService } from '../previews.service';

const steps: StepDefinitions = ({ given, then }) => {
  let clock: Date;
  let service: PreviewsService;
  let token: string;

  beforeEach(() => {
    clock = new Date();
    service = createPreviewsService({
      repository: createMockPreviewsRepository(),
      contentItems: createMockContentItemsRepository(),
      engines: createMockEnginesRepository(),
      languages: createMockLanguagesRepository(),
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
};

autoBindSteps([loadFeature(featurePath(__dirname, 'previews.service.feature'))], [steps]);
