import { autoBindSteps, loadFeature, type StepDefinitions } from 'jest-cucumber';
import { featurePath } from '@test/support/test-app';
import { createMockContentItemsRepository } from '@/features/content-items';
import { createMockLanguagesRepository } from '@/features/languages';
import { createMockManifestsRepository } from '@/features/manifests';
import { neverPublishedFixtures, publishingFixtures } from '../publishing.fixtures';
import type { DeliveryRecord } from '../publishing.repository';
import { createMockPublishingRepository } from '../publishing.repository.mock';
import { createPublishingService, type PublishingService } from '../publishing.service';
import type { ChangeReport, DeliveryStatus } from '../publishing.types';

const steps: StepDefinitions = ({ given, when, then }) => {
  let seed: DeliveryRecord;
  let clock: Date;
  let built: PublishingService | undefined;
  let status: DeliveryStatus | undefined;
  let report: ChangeReport | undefined;

  beforeEach(() => {
    seed = publishingFixtures();
    clock = new Date('2026-10-02T08:00:00.000Z');
    built = undefined;
    status = undefined;
    report = undefined;
  });

  /** Built lazily so Given steps can shape the seed first; then kept for the whole scenario. */
  const service = (): PublishingService => {
    built ??= createPublishingService({
      repository: createMockPublishingRepository(seed),
      contentItems: createMockContentItemsRepository(),
      manifests: createMockManifestsRepository(),
      languages: createMockLanguagesRepository(),
      now: () => clock,
    });
    return built;
  };

  const read = (): DeliveryStatus => {
    if (!status) throw new Error('The delivery status was not read');
    return status;
  };

  given(/^the last publish was at "(.*)"$/, (iso: string) => {
    seed.lastPublishAt = new Date(iso);
  });

  given(/^the clock reads "(.*)"$/, (iso: string) => {
    clock = new Date(iso);
  });

  given(/^the CMS and public buckets are both at revision (\d+)$/, (revision: string) => {
    const r = Number(revision);
    Object.assign(seed.rebuild, { requestId: r, completionId: r });
    Object.assign(seed.publish, { intendedRevision: r, representedRevision: r });
  });

  given('a rebuild is running', () => {
    Object.assign(seed.rebuild, { state: 'running', running: true });
  });

  given('a publish is running', () => {
    Object.assign(seed.publish, { state: 'running', running: true, runningRevision: seed.publish.intendedRevision });
  });

  given('nothing has ever been published', () => {
    seed = neverPublishedFixtures();
  });

  when('I read the delivery status', async () => {
    status = await service().status();
  });

  when(/^a rebuild is scheduled because "(.*)"$/, async (reason: string) => {
    await service().scheduleRebuild(reason);
  });

  when(/^"(.*)" requests a publish$/, async (by: string) => {
    await service().requestPublish(by);
  });

  when('I read the change report', async () => {
    report = await service().changes();
  });

  then(/^it should be (\d+) days since the last publish$/, (days: string) => {
    expect(read().daysSincePublish).toBe(Number(days));
  });

  then('it should be no days since the last publish', () => {
    expect(read().daysSincePublish).toBeNull();
  });

  then(/^the rebuild should be at revision (\d+)$/, (revision: string) => {
    expect(read().rebuild).toMatchObject({ requestId: Number(revision), completionId: Number(revision) });
  });

  then(/^the publish state should be "(.*)"$/, (state: string) => {
    expect(read().publish.state).toBe(state);
  });

  then(/^the rebuild state should be "(.*)"$/, (state: string) => {
    expect(read().rebuild.state).toBe(state);
  });

  then(/^the public bucket should represent revision (\d+)$/, (revision: string) => {
    expect(read().publish.representedRevision).toBe(Number(revision));
  });

  then(/^the rebuild should be scheduled with the reason "(.*)"$/, (reason: string) => {
    expect(read().rebuild).toMatchObject({ scheduled: true, pendingReasons: [reason] });
  });

  then('the change report should be empty', () => {
    expect(report).toEqual({ since: null, changes: null });
  });
};

autoBindSteps([loadFeature(featurePath(__dirname, 'publishing.service.feature'))], [steps]);
