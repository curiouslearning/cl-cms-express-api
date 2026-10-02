import { defineFeature, loadFeature } from 'jest-cucumber';
import { captureError, expectErrorNamed } from '@test/support/service-steps';
import { featurePath } from '@test/support/test-app';
import { createMockContentItemsRepository } from '@/features/content-items';
import { createMockLanguagesRepository } from '@/features/languages';
import { createMockManifestsRepository } from '@/features/manifests';
import type { PublishingJobRecord } from '../publishing.repository';
import { createMockPublishingRepository } from '../publishing.repository.mock';
import { createPublishingService } from '../publishing.service';
import { JOB_KINDS, type ChangeReport, type JobKind, type PublishingStatus } from '../publishing.types';

const feature = loadFeature(featurePath(__dirname, 'publishing.service.feature'));

const asKind = (value: string): JobKind => {
  const kind = JOB_KINDS.find((k) => k === value);
  if (!kind) throw new Error(`Unknown job kind ${value}`);
  return kind;
};

defineFeature(feature, (test) => {
  let lastPublishAt: Date | null;
  let jobs: PublishingJobRecord[];
  let clock: Date;
  let status: PublishingStatus;
  let report: ChangeReport;
  let thrown: unknown;

  const service = () =>
    createPublishingService({
      repository: createMockPublishingRepository({ lastPublishAt, jobs }),
      contentItems: createMockContentItemsRepository(),
      manifests: createMockManifestsRepository(),
      languages: createMockLanguagesRepository(),
      now: () => clock,
    });

  beforeEach(() => {
    lastPublishAt = null;
    jobs = [];
    clock = new Date();
  });

  test('Days since the last publish come from the clock', ({ given, and, when, then }) => {
    given(/^the last publish was at "(.*)"$/, (iso: string) => {
      lastPublishAt = new Date(iso);
    });
    and(/^the clock reads "(.*)"$/, (iso: string) => {
      clock = new Date(iso);
    });
    when('I read the publishing status', async () => {
      status = await service().status();
    });
    then(/^it should be (\d+) days since the last publish$/, (days: string) => {
      expect(status.daysSincePublish).toBe(Number(days));
    });
  });

  test('Nothing to report before the first publish', ({ given, when, then }) => {
    given('nothing has ever been published', () => {
      lastPublishAt = null;
    });
    when('I read the change report', async () => {
      report = await service().changes();
    });
    then('the change report should be empty', () => {
      expect(report).toEqual({ since: null, changes: null });
    });
  });

  test('Only one job of a kind runs at a time', ({ given, when, then }) => {
    given(/^a "(.*)" job is running$/, (kind: string) => {
      jobs = [
        {
          id: 'd0000000-0000-4000-8000-0000000000aa',
          kind: asKind(kind),
          state: 'running',
          requestedBy: 'admin@example.org',
          requestedAt: new Date(),
          finishedAt: null,
          error: null,
        },
      ];
    });
    when(/^I try to start a "(.*)" job$/, async (kind: string) => {
      thrown = await captureError(() => service().startJob({ kind: asKind(kind) }, 'editor@example.org'));
    });
    then(/^a "(.*)" should be raised$/, (name: string) => {
      expectErrorNamed(thrown, name);
    });
  });
});
