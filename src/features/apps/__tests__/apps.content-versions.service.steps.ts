import { autoBindSteps, loadFeature, type StepDefinitions } from 'jest-cucumber';
import { featurePath } from '@test/support/test-app';
import {
  liveVersionsOf,
  mirrorSourceOf,
  publicStatusOf,
  servedDocumentOf,
  servedVersionOf,
  type PublicState,
  type VersionRow,
} from '../apps.content-versions';

const steps: StepDefinitions = ({ given, then }) => {
  let versions: VersionRow[];
  let state: PublicState;

  const live = (): VersionRow[] => liveVersionsOf(versions);

  given('the content versions, newest first:', (rows: { id: string; schema: string }[]) => {
    versions = rows.map((r) => ({ id: r.id, schemaId: r.schema }));
  });

  then(/^the live versions should be "(.*)"$/, (ids: string) => {
    expect(live().map((v) => v.id).join(', ')).toBe(ids);
  });

  then(/^with "(.*)" active the served version should be "(.*)" and the mirror source "(.*)"$/, (active: string, served: string, mirror: string) => {
    expect([servedVersionOf(live(), active)?.id, mirrorSourceOf(live(), active)?.id]).toEqual([served, mirror]);
  });

  then(/^with (?:"(.*)"|nothing) active there should be no served version and the mirror source "(.*)"$/, (active: string | undefined, mirror: string) => {
    const activeId = active ?? null;
    expect([servedVersionOf(live(), activeId), mirrorSourceOf(live(), activeId)?.id]).toEqual([undefined, mirror]);
  });

  then(/^with "(.*)" active there should be no served version and no mirror source$/, (active: string) => {
    expect([servedVersionOf(live(), active), mirrorSourceOf(live(), active)]).toEqual([undefined, undefined]);
  });

  given(
    /^a content that (has|has no) versions, whose served version (.*), and whose stored document (holds no reference|holds references)$/,
    (versioned: string, served: string, stored: string) => {
      const servedState =
        served === 'does not exist'
          ? undefined
          : { hasReferences: served.startsWith('has references'), resolved: served.endsWith('and a snapshot') };
      state = { versioned: versioned === 'has', served: servedState, storedHoldsReferences: stored === 'holds references' };
    },
  );

  then(/^its public status should be "(.*)"$/, (status: string) => {
    expect(publicStatusOf(state)).toBe(status);
  });

  then(/^a served version with the data (\S+) and the snapshot (\S+) should serve (\S+)$/, (data: string, snapshot: string, served: string) => {
    const version = { data: JSON.parse(data) as Record<string, unknown>, resolved: JSON.parse(snapshot) as Record<string, unknown> };
    expect(servedDocumentOf(version)).toEqual(JSON.parse(served));
  });

  then(/^a served version with the data (\S+) and no snapshot should serve (\S+)$/, (data: string, served: string) => {
    expect(servedDocumentOf({ data: JSON.parse(data) as Record<string, unknown>, resolved: null })).toEqual(JSON.parse(served));
  });
};

autoBindSteps([loadFeature(featurePath(__dirname, 'apps.content-versions.service.feature'))], [steps]);
