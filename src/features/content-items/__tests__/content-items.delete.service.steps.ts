import { autoBindSteps, loadFeature, type StepDefinitions } from 'jest-cucumber';
import type { Response } from 'supertest';
import { createMockEnginesRepository } from '@/features/engines';
import { createMockLanguagesRepository } from '@/features/languages';
import { assertContentKey, iconPath, packManifestPath } from '@/features/v2-format';
import { createMemoryObjectStore, type ObjectStore } from '@/shared/storage/object-store';
import { as, createTestContext, featurePath } from '@test/support/test-app';
import { contentItemsModule } from '..';
import { createMockUploadClaimsRepository } from '../content-items.claims.repository.mock';
import type { PendingPackDeletionsRepository } from '../content-items.pending.repository';
import { createMockPendingPackDeletionsRepository } from '../content-items.pending.repository.mock';
import type { ContentItemsRepository } from '../content-items.repository';
import { createMockContentItemsRepository } from '../content-items.repository.mock';
import { createContentItemsService } from '../content-items.service';
import type { PackReferences, PinningManifest } from '../content-items.types';
import { captureError } from '@test/support/service-steps';

const publicKeys = (id: string): string[] => [packManifestPath(id), `static/packs/${id}/files/a.png`, iconPath(id)];
const nothingUsed = (): PackReferences => ({ liveRevision: null, live: new Set(), recent: new Set(), publishRunning: false });

const steps: StepDefinitions = ({ given, when, then }) => {
  let repository: ContentItemsRepository;
  let pending: PendingPackDeletionsRepository;
  let store: ObjectStore;
  let failing: Set<string>;
  let reads: PackReferences[];
  let id = '';
  let answer: Response | undefined;
  let pins: Map<string, PinningManifest[]>;
  let pinnedAfterCheck = false;
  let refusal: unknown;

  given(/^the mock content with the public files of "(.*)"$/, async (itemId: string) => {
    id = itemId;
    pins = new Map();
    pinnedAfterCheck = false;
    // The repository's own pin check (#121 review) reads the same pins as the service's port.
    repository = createMockContentItemsRepository(undefined, { pinned: (ids) => Promise.resolve(new Set(ids.filter((one) => pins.has(one)))) });
    pending = createMockPendingPackDeletionsRepository();
    failing = new Set();
    reads = [nothingUsed(), nothingUsed()];
    const inner = createMemoryObjectStore({}, { assertKey: assertContentKey });
    store = {
      ...inner,
      delete: async (key) => {
        if (failing.has(key)) throw new Error('permission denied');
        await inner.delete(key);
      },
    };
    for (const key of publicKeys(itemId)) await store.putBytes(key, Buffer.from('x'), 'application/octet-stream');
  });

  given('the second read says a publish is running', () => {
    reads[1] = { ...nothingUsed(), publishRunning: true };
  });

  given(/^the second read says the recent revisions use "(.*)"$/, (used: string) => {
    reads[1] = { ...nothingUsed(), recent: new Set([used]) };
  });

  given(/^the references say the live revision uses "(.*)" and no recent revision does$/, (used: string) => {
    // Never so in the real references (the recent set starts as a copy of the live one): only a fake can show that the
    // route answers the service's value (Git Issue #71).
    const liveOnly: PackReferences = { ...nothingUsed(), liveRevision: 1, live: new Set([used]) };
    reads = [liveOnly, liveOnly];
  });

  given(/^the manifest "(.*)" of "(.*)" pins "(.*)"$/, (name: string, langCode: string, itemId: string) => {
    pins.set(itemId, [...(pins.get(itemId) ?? []), { id: `m-${langCode}`, name, langCode }]);
  });

  given(/^the manifest "(.*)" of "(.*)" pins "(.*)" just after the service's pin check$/, (name: string, langCode: string, itemId: string) => {
    pins.set(itemId, [...(pins.get(itemId) ?? []), { id: `m-${langCode}`, name, langCode }]);
    pinnedAfterCheck = true;
  });

  when(/^"(.*)" tries to delete "(.*)" with force$/, async (by: string, itemId: string) => {
    let read = 0;
    let checks = 0;
    const service = createContentItemsService({
      repository,
      engines: createMockEnginesRepository(),
      languages: createMockLanguagesRepository(),
      packReferences: () => Promise.resolve(reads[Math.min(read++, reads.length - 1)] ?? nothingUsed()),
      // The first check answers no pin when the pin lands just after it.
      pinnedBy: (ids) =>
        Promise.resolve(pinnedAfterCheck && checks++ === 0 ? new Map() : new Map(ids.flatMap((one) => (pins.has(one) ? [[one, pins.get(one) ?? []] as const] : [])))),
      pendingDeletions: pending,
      contentObjects: store,
    });
    refusal = await captureError(() => service.deleteVersion(itemId, { force: true, by }));
  });

  then(/^the delete should be refused with "(.*)" naming the manifest "(.*)" of "(.*)"$/, async (code: string, name: string, langCode: string) => {
    expect(refusal).toMatchObject({ status: 409, code, details: { manifests: [{ id: `m-${langCode}`, name, langCode }] } });
    expect(await repository.findById(id)).toBeDefined();
  });

  given(/^the content store fails to delete the icon of "(.*)"$/, (itemId: string) => {
    failing.add(iconPath(itemId));
  });

  when(/^"(.*)" deletes "(.*)"$/, async (by: string, itemId: string) => {
    let read = 0;
    const service = createContentItemsService({
      repository,
      engines: createMockEnginesRepository(),
      languages: createMockLanguagesRepository(),
      packReferences: () => Promise.resolve(reads[Math.min(read++, reads.length - 1)] ?? nothingUsed()),
      pendingDeletions: pending,
      contentObjects: store,
    });
    await service.deleteVersion(itemId, { force: false, by });
  });

  when(/^an editor deletes "(.*)" with force through the route$/, async (itemId: string) => {
    let read = 0;
    const router = contentItemsModule({
      repository,
      engines: createMockEnginesRepository(),
      languages: createMockLanguagesRepository(),
      packReferences: () => Promise.resolve(reads[Math.min(read++, reads.length - 1)] ?? nothingUsed()),
      pendingDeletions: pending,
      objects: createMemoryObjectStore(),
      contentObjects: store,
      claims: createMockUploadClaimsRepository(),
      languageExists: () => Promise.resolve(true),
      provenance: { get: () => Promise.reject(new Error('not used here')) },
    });
    const ctx = createTestContext({ extraMounts: [{ path: '/api/fake-references/content-items', access: 'signed-in', router }] });
    try {
      await ctx.ready;
      answer = await as(ctx.server, 'editor').delete(`/api/fake-references/content-items/${itemId}?force=true`);
    } finally {
      await ctx.dispose();
    }
  });

  then('the answer should be 200 with publicFilesKept false', () => {
    expect(answer?.status).toBe(200);
    expect(answer?.body).toMatchObject({ item: { id }, publicFilesKept: false });
  });

  then(/^its public files should (be gone|still be there)$/, async (how: string) => {
    for (const key of publicKeys(id)) expect(await store.exists(key)).toBe(how === 'still be there');
  });

  then('nothing should be pending', async () => {
    expect(await pending.findAll()).toEqual([]);
  });

  then(/^"(.*)" should be pending$/, async (itemId: string) => {
    expect((await pending.findAll()).map((row) => row.itemId)).toEqual([itemId]);
  });

  then('the version should no longer exist', async () => {
    expect(await repository.findById(id)).toBeUndefined();
  });
};

autoBindSteps([loadFeature(featurePath(__dirname, 'content-items.delete.service.feature'))], [steps]);
