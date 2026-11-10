import { autoBindSteps, loadFeature, type StepDefinitions } from 'jest-cucumber';
import { featurePath } from '@test/support/test-app';
import { wordAdapter } from '../mcp/asset-types/word';
import { planUpsert, type PlannerDeps, type UpsertPlan } from '../mcp/library.upsert';
import type { ReferenceResolver } from '../mcp/library.references';

/** A partial object standing in for a dependency the scenario never reaches. */
const stub = (partial: object): never => partial as never;

const steps: StepDefinitions = ({ given, when, then }) => {
  let stored: { tags: string[] | null };
  let plan: UpsertPlan;

  given(/^a word "(.*)" stored with tags (.*)$/, (_text: string, tags: string) => {
    stored = { tags: JSON.parse(tags) as string[] | null };
  });

  when(/^the planner compares the item (.*)$/, async (json: string) => {
    const resolver: ReferenceResolver = stub({ resolveAll: () => Promise.resolve([]) });
    const adapter = wordAdapter(stub({}), resolver);
    const upsert = adapter.upsert;
    if (!upsert) throw new Error('The word adapter has no upsert');
    // The stored word as a raw record gives it: `tags` may be null.
    const existing = new Map([['cat', { id: 'w1', fields: { text: 'cat', gloss: null, tags: stored.tags }, references: [] as string[] }]]);
    const deps: PlannerDeps = {
      resolver,
      registry: () => Promise.resolve(new Map([['w1', { key: 'en.word.cat', contentFingerprint: 'fp', audioFingerprint: null }]])),
      languageSoundIds: () => Promise.resolve(new Set<string>()),
    };
    plan = await planUpsert(deps, { ...upsert, existing: () => Promise.resolve(existing) }, 'en', 'word', [JSON.parse(json)]);
  });

  then(/^the plan has (\d+) changed and (\d+) unchanged$/, (changed: string, unchanged: string) => {
    expect({ changed: plan.changed.length, unchanged: plan.unchanged, conflicts: plan.conflicts }).toEqual({ changed: Number(changed), unchanged: Number(unchanged), conflicts: [] });
  });
};

autoBindSteps([loadFeature(featurePath(__dirname, 'library.upsert.planner.service.feature'))], [steps]);
