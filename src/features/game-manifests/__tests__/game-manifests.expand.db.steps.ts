import { loadFeature, defineFeature } from 'jest-cucumber';
import request from 'supertest';
import { createLanguageAppsBuilder, type LanguageAppList } from '@/features/language-apps';
import { MOCK_USER_HEADER, MOCK_USERS } from '@/features/users';
import { createTestContext, featurePath, type TestContext } from '@test/support/test-app';

const feature = loadFeature(featurePath(__dirname, 'game-manifests.expand.db.feature'));

/** What both images must agree on: each app's key, state, title and order of appearance (versions aside). */
const shown = (list: LanguageAppList) => list.apps.map((app) => ({ appKey: app.appKey, state: app.state, title: app.title, visible: app.visible }));

defineFeature(feature, (test) => {
  let ctx: TestContext;

  afterEach(() => {
    ctx.dispose();
  });

  test('After Apps tab edits, the old rule over the old choices lists what the language manifest lists', ({ given, when, and, then }) => {
    given('the app has started on a fresh database', async () => {
      ctx = createTestContext();
      await ctx.ready;
    });

    const apply = async (lang: string, rows: { change: string }[]): Promise<void> => {
      for (const { change } of rows) {
        const verb = change.slice(0, change.indexOf(' '));
        const rest = change.slice(change.indexOf(' ') + 1);
        const agent = request(ctx.app);
        const editor = { [MOCK_USER_HEADER]: MOCK_USERS.editor };
        let response: request.Response;
        if (verb === 'state') {
          const [appKey = '', state = ''] = rest.split(' ');
          response = await agent.put(`/api/languages/${lang}/apps/${appKey}/state`).set(editor).send({ state });
        } else if (verb === 'title') {
          const appKey = rest.slice(0, rest.indexOf(' '));
          const title = JSON.parse(rest.slice(rest.indexOf(' ') + 1)) as string;
          response = await agent.put(`/api/languages/${lang}/apps/${appKey}/title`).set(editor).send({ title });
        } else if (verb === 'order') {
          response = await agent.put(`/api/languages/${lang}/apps/order`).set(editor).send({ appKeys: rest.split(', ') });
        } else {
          response = await agent.delete(`/api/languages/${lang}/apps/${rest}/override`).set(editor);
        }
        expect(response.status).toBeLessThan(300);
      }
    };

    when(/^an editor makes these Apps tab changes to "(.*)":$/, (lang: string, rows: { change: string }[]) => apply(lang, rows));
    and(/^an editor makes these Apps tab changes to "(.*)":$/, (lang: string, rows: { change: string }[]) => apply(lang, rows));

    then(
      /^for "(.*)" and "(.*)" the old rule over the stored choices lists the same apps, states, titles and order as the language manifest$/,
      async (...codes: string[]) => {
        const { contentItems, engines, languageAppOverrides } = ctx.repositories;
        const previousImage = createLanguageAppsBuilder({ contentItems, engines, overrides: languageAppOverrides });
        for (const code of codes) {
          const current = (await request(ctx.app).get(`/api/languages/${code}/apps`).set(MOCK_USER_HEADER, MOCK_USERS.editor)).body as LanguageAppList;
          expect(current.manifest?.version).toBeGreaterThan(1);
          expect(shown(await previousImage.build(code))).toEqual(shown(current));
        }
      },
    );
  });
});
