import { sql } from 'drizzle-orm';
import { autoBindSteps, loadFeature, type StepDefinitions } from 'jest-cucumber';
import { testDatabase } from '@test/support/database';
import { as, createTestContext, featurePath, type TestContext } from '@test/support/test-app';
import { request } from '@test/support/test-server';

const oldRows = async (): Promise<unknown[][]> => {
  const { db } = testDatabase();
  return [
    (await db.execute(sql`select * from manifests order by id`)).rows,
    (await db.execute(sql`select * from publishing_state order by id`)).rows,
  ];
};

const steps: StepDefinitions = ({ given, when, then, and }) => {
  let ctx: TestContext;
  let before: unknown[][] = [];
  let statuses: number[] = [];

  afterEach(async () => {
    await ctx.dispose();
  });

  given('the app runs on the seeded database, and both old tables hold a row of an earlier release', async () => {
    ctx = createTestContext();
    await ctx.ready;
    const { db } = testDatabase();
    await db.execute(sql`
      insert into manifests (id, type, name, lang_code, display_name, display_name_native, description, enabled, entries, created_at, updated_at)
      values ('old-1', 'other', 'all-development', '', '', '', '', true, '[]', now(), now())`);
    await db.execute(sql`
      insert into publishing_state (id, cms_bucket, public_bucket, base_url, public_base_url, cdn_enabled, rebuild_state, rebuild_running,
        rebuild_scheduled, rebuild_pending_reasons, rebuild_request_id, rebuild_completion_id, publish_state, publish_running,
        publish_intended_revision, publish_represented_revision)
      values (1, '{}', '{}', '', '', false, 'current', false, false, '[]', 3, 3, 'succeeded', false, 3, 3)
      on conflict do nothing`);
    before = await oldRows();
  });

  when('a language, an engine and a content item change, by an admin and by a token, and the server starts again', async () => {
    const admin = as(ctx.server, 'admin');
    const item = '/api/content-items/c0000000-0000-4000-8000-000000000005';
    const token = await admin.post('/api/mcp-tokens').send({ name: 'old model', permission: 'edit' });
    const bearer = { Authorization: `Bearer ${(token.body as { token: string }).token}` };
    const answers = [
      await admin.post('/api/languages').send({ code: 'yo', displayName: 'Yoruba' }),
      await admin.patch('/api/languages/yo').send({ description: 'Pilot' }),
      await admin.delete('/api/languages/yo'),
      await admin.patch('/api/engines/ftm').send({ orientation: 'auto' }),
      await admin.patch(item).send({ versionNotes: 'Checked' }),
      await request(ctx.server).patch('/api/languages/fr').set(bearer).send({ description: 'By a token' }),
      await admin.delete(item),
    ];
    statuses = answers.map(({ status }) => status);
    await ctx.restart();
  });

  then('every change should have succeeded', () => {
    expect(statuses).toEqual([201, 200, 204, 200, 200, 200, 204]);
  });

  and('both old tables should hold exactly the rows they held', async () => {
    expect(before.map((rows) => rows.length)).not.toContain(0);
    expect(await oldRows()).toEqual(before);
  });
};

autoBindSteps([loadFeature(featurePath(__dirname, 'old-model.db.feature'))], [steps]);
