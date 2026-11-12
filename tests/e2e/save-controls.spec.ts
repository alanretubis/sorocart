import type { Page } from '@playwright/test';
import { expect, test } from './fixtures';
import { clickEdit, hero, hideSettingsPanel, hideSidebar, openBuilder, ordered } from './helpers/blocks';
import type { StoreApi } from './helpers/store';

const heroTitle = async (api: StoreApi): Promise<string | undefined> => {
  const c = (await api.readDraft()).components[0];
  return c?.type === 'HERO' ? c.props.title : undefined;
};

async function typeHeroTitle(page: Page, title: string): Promise<void> {
  const edit = page.getByRole('button', { name: 'Edit hero block' });
  if ((await edit.getAttribute('aria-expanded')) !== 'true') await clickEdit(page, edit);
  await page.getByLabel('Title', { exact: true }).fill(title);
  await expect(page.locator('[data-block-cell]').getByRole('heading', { name: title })).toBeVisible();
}

test.describe('auto-save off (the default)', () => {
  test.use({ autoSave: false });

  test('an edit is held until Save changes is pressed', async ({ owner }) => {
    const { page, api, publicKey } = owner;
    const tag = publicKey.slice(-8);
    const [before, after] = [`Before ${tag}`, `After ${tag}`];
    await api.saveDraft({ components: ordered([hero('h', before)]) });
    await openBuilder(page, 1);

    await expect(page.getByRole('switch', { name: 'Auto-save' })).not.toBeChecked();
    const save = page.getByRole('button', { name: 'Save changes' });
    await expect(save).toBeDisabled();

    await typeHeroTitle(page, after);
    await expect(page.getByRole('status').filter({ hasText: 'Unsaved changes' })).toBeVisible();
    await expect(save).toBeEnabled();
    // Nothing reached the server while auto-save was off.
    await page.waitForTimeout(1500);
    expect(await heroTitle(api)).toBe(before);

    await hideSettingsPanel(page);
    await save.click();
    await expect.poll(() => heroTitle(api)).toBe(after);
    await expect(page.getByRole('status').filter({ hasText: 'All changes saved' })).toBeVisible();
    await expect(save).toBeDisabled();
  });

  test('Publish saves held-back edits first', async ({ owner }) => {
    const { page, api, publicKey } = owner;
    const tag = publicKey.slice(-8);
    const [before, after] = [`Before ${tag}`, `After ${tag}`];
    await api.saveDraft({ components: ordered([hero('h', before)]) });
    await openBuilder(page, 1);
    await typeHeroTitle(page, after);
    // The draft still holds the old value: only Publish can send the edit.
    expect(await heroTitle(api)).toBe(before);
    await page.getByRole('button', { name: 'Publish', exact: true }).click();
    await expect(page.getByText('Store published')).toBeVisible();
    expect(await heroTitle(api)).toBe(after);
    await page.goto(`/store/${publicKey}`);
    await expect(page.getByRole('heading', { name: after, exact: true })).toBeVisible();
  });

  test('switching auto-save on sends the held-back edit, and the choice survives a reload', async ({ owner }) => {
    const { page, api, publicKey } = owner;
    const tag = publicKey.slice(-8);
    const [before, after] = [`Before ${tag}`, `After ${tag}`];
    await api.saveDraft({ components: ordered([hero('h', before)]) });
    await openBuilder(page, 1);
    await typeHeroTitle(page, after);

    await hideSettingsPanel(page);
    await hideSidebar(page);
    await page.getByRole('switch', { name: 'Auto-save' }).click();
    await expect.poll(() => heroTitle(api)).toBe(after);
    await expect(page.getByRole('button', { name: 'Save changes' })).toHaveCount(0);

    await page.reload();
    await expect(page.getByRole('switch', { name: 'Auto-save' })).toBeChecked();
  });
});

test('with auto-save on, an edit is saved without pressing anything', async ({ owner }) => {
  const { page, api, publicKey } = owner;
  const tag = publicKey.slice(-8);
  await api.saveDraft({ components: ordered([hero('h', `Before ${tag}`)]) });
  await openBuilder(page, 1);
  await expect(page.getByRole('switch', { name: 'Auto-save' })).toBeChecked();
  await typeHeroTitle(page, `After ${tag}`);
  await expect.poll(() => heroTitle(api)).toBe(`After ${tag}`);
});
