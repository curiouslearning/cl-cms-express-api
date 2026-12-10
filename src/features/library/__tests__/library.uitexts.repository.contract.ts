import { randomUUID } from 'node:crypto';
import type { StepDefinitions } from 'jest-cucumber';
import type { UiTextRecord, UiTextRepository } from '../library.repository';
import type { RegistryCall, SyllableRig } from './library.textassets.repository.contract';

/** The stores and the failing registry of one run; `referenced` stays empty (no content references UI text). */
export type UiTextRig = SyllableRig;

const AT = Date.parse('2026-12-10T00:00:00.000Z');
let tick = 0;
const nextTime = (): Date => new Date(AT + (tick += 1) * 1000);

const row = (languageCode: string, uiKey: string, text: string, extra: Partial<UiTextRecord> = {}): UiTextRecord => ({
  id: randomUUID(),
  languageCode,
  uiKey,
  text,
  position: null,
  sourceText: null,
  approvedAt: null,
  approvedBy: null,
  audioKey: null,
  audioType: null,
  audioFingerprint: null,
  audioBytes: null,
  createdAt: nextTime(),
  updatedAt: nextTime(),
  ...extra,
});

const outcome = (value: unknown): string | undefined => (typeof value === 'string' ? value : undefined);

/**
 * The contract of the UI text repository (Git Issue #43, library.uitexts.repository.feature), on the mock and on
 * Postgres: unique by app key per language, a library key built from the app key, the source's order, `withKey`, and a
 * registry failure that leaves nothing behind.
 */
export const uiTextContract =
  (factory: () => Promise<UiTextRig>): StepDefinitions =>
  ({ given, when, then }) => {
    let rig: UiTextRig;
    let result: unknown;
    let failed = false;
    let before = '';
    let deletedId = '';

    const store = (): UiTextRepository => rig.repo.uiTexts;
    const named = async (uiKey: string, languageCode: string): Promise<UiTextRecord> => {
      const found = (await store().list(languageCode)).find((r) => r.uiKey === uiKey);
      if (!found) throw new Error(`No UI text "${uiKey}" in "${languageCode}"`);
      return found;
    };
    const snapshot = async (): Promise<string> => JSON.stringify({ en: await store().list('en'), registry: await rig.repo.listAssets('en') });
    const inserted = async (r: UiTextRecord): Promise<void> => {
      expect(outcome(await store().insert(r))).toBeUndefined();
    };

    given('a library repository for UI text', async () => {
      rig = await factory();
      result = undefined;
      failed = false;
    });

    given(/^the UI text "([^"]*)" "([^"]*)" in "([^"]*)" at position (\d+)$/, async (uiKey: string, text: string, languageCode: string, position: string) => {
      await inserted(row(languageCode, uiKey, text, { position: Number(position) }));
    });
    given(/^the UI text "([^"]*)" "([^"]*)" in "([^"]*)"$/, async (uiKey: string, text: string, languageCode: string) => {
      await inserted(row(languageCode, uiKey, text));
    });
    given(/^the UI text "([^"]*)" "([^"]*)" in "([^"]*)" with the recording "([^"]*)"$/, async (uiKey: string, text: string, languageCode: string, audioKey: string) => {
      await inserted(row(languageCode, uiKey, text, { position: 0, audioKey, audioType: 'audio/wav', audioFingerprint: 'f'.repeat(64), audioBytes: 44 }));
    });
    given(/^the registry will fail after "([^"]*)"$/, (call: string) => {
      rig.failAfter.call = call as RegistryCall;
    });

    when(/^I insert the UI text "([^"]*)" "([^"]*)" in "([^"]*)"$/, async (uiKey: string, text: string, languageCode: string) => {
      result = await store().insert(row(languageCode, uiKey, text));
    });
    when(/^I change the UI text "([^"]*)" in "([^"]*)" to "([^"]*)"$/, async (uiKey: string, languageCode: string, text: string) => {
      result = await store().update((await named(uiKey, languageCode)).id, { text, updatedAt: nextTime() });
    });
    when(/^I delete the UI text "([^"]*)" in "([^"]*)"$/, async (uiKey: string, languageCode: string) => {
      const found = await named(uiKey, languageCode);
      deletedId = found.id;
      result = await store().delete(found.id);
    });
    when(/^I try to "([^"]*)"$/, async (operation: string) => {
      before = await snapshot();
      failed = false;
      try {
        if (operation === 'create a UI text') await store().insert(row('en', 'common.close', 'Close', { position: 1 }));
        else if (operation === 'change a UI text') await store().update((await named('common.cancel', 'en')).id, { text: 'Cancel now', updatedAt: nextTime() });
        else if (operation === 'delete a UI text') await store().delete((await named('common.cancel', 'en')).id);
        else throw new Error(`Unknown operation ${operation}`);
      } catch {
        failed = true;
      }
    });

    then(/^the write should return the UI text "([^"]*)" "([^"]*)"$/, (uiKey: string, text: string) => {
      expect(outcome(result)).toBeUndefined();
      expect(result).toMatchObject({ uiKey, text });
    });
    then(/^the write should report "([^"]*)"$/, (expected: string) => {
      expect(outcome(result)).toBe(expected);
    });
    then(/^the UI text "([^"]*)" in "([^"]*)" should have the live registry key "([^"]*)"$/, async (uiKey: string, languageCode: string, key: string) => {
      const asset = await rig.repo.findAsset((await named(uiKey, languageCode)).id);
      expect(asset?.key).toBe(key);
      expect(asset?.assetType).toBe('ui_text');
      expect(asset?.retiredAt).toBeNull();
    });
    then(/^the registry text of the UI text "([^"]*)" in "([^"]*)" should be "([^"]*)"$/, async (uiKey: string, languageCode: string, text: string) => {
      expect((await rig.repo.findAsset((await named(uiKey, languageCode)).id))?.text).toBe(text);
    });
    then(/^the registry should hold (\d+) UI text rows? for "([^"]*)"$/, async (n: string, languageCode: string) => {
      expect((await rig.repo.listAssets(languageCode)).filter((asset) => asset.assetType === 'ui_text')).toHaveLength(Number(n));
    });
    then(/^the UI texts of "([^"]*)" should be "([^"]*)"$/, async (languageCode: string, keys: string) => {
      expect((await store().list(languageCode)).map((r) => r.uiKey).join(', ')).toBe(keys);
    });
    then(/^the rows with the app key "([^"]*)" should be "([^"]*)"$/, async (uiKey: string, rows: string) => {
      expect((await store().withKey(uiKey)).map((r) => `${r.languageCode}: ${r.text}`).join(', ')).toBe(rows);
    });
    then(/^the deleted UI text should have the recording "([^"]*)"$/, (audioKey: string) => {
      expect(outcome(result)).toBeUndefined();
      expect((result as UiTextRecord).audioKey).toBe(audioKey);
    });
    then('the registry row of the deleted UI text should be retired', async () => {
      expect((await rig.repo.findAsset(deletedId))?.retiredAt).not.toBeNull();
    });
    then(/^"([^"]*)" should count (\d+) UI texts?$/, async (languageCode: string, n: string) => {
      expect(await store().count(languageCode)).toBe(Number(n));
    });
    then('the operation should have failed', () => {
      expect(failed).toBe(true);
    });
    then('the UI texts and the registry should be unchanged', async () => {
      expect(await snapshot()).toBe(before);
    });
  };
