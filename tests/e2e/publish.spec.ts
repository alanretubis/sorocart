import type { Page } from '@playwright/test';
import { expect, test } from './fixtures';
import { clickEdit, hero, openBuilder, ordered } from './helpers/blocks';
import { openStoreSettings, storePage } from './helpers/builder';
import type { StoreApi } from './helpers/store';
import { DEFAULT_THEME } from '../../src/lib/themePresets';
import { storefrontUrl } from './helpers/store';

// Titles carry part of the owner's key, so a version seen on a page can only be this test's.
const titles = (publicKey: string) => {
  const tag = publicKey.slice(-8);
  return { v1: `First version ${tag}`, v2: `Second version ${tag}`, v3: `Third version ${tag}` };
};

const heroTitle = async (api: StoreApi): Promise<string | undefined> => {
  const c = (await api.readDraft()).components[0];
  return c?.type === 'HERO' ? c.props.title : undefined;
};

/** Edits the Home hero's title in the builder and waits for auto-save to store it (the owner fixture turns it on). */
async function editHeroTitle(page: Page, api: StoreApi, title: string): Promise<void> {
  const edit = page.getByRole('button', { name: 'Edit hero block' });
  // The Edit button toggles the settings panel; open it only if it is closed.
  if ((await edit.getAttribute('aria-expanded')) !== 'true') await clickEdit(page, edit);
  await expect(edit).toHaveAttribute('aria-expanded', 'true');
  await page.getByLabel('Title', { exact: true }).fill(title);
  await expect(page.locator('[data-block-cell]').getByRole('heading', { name: title })).toBeVisible();
  await expect.poll(() => heroTitle(api)).toBe(title);
}

/** Opens a store address and asserts it shows `shown` (and, once loaded, not `hidden`). */
async function expectShows(page: Page, path: string, shown: string, hidden: string[]): Promise<void> {
  await page.goto(path);
  await expect(page.getByRole('heading', { name: shown, exact: true })).toBeVisible();
  for (const h of hidden) await expect(page.getByText(h, { exact: true })).toHaveCount(0);
}

test.describe('with manual saving', () => {
  test.use({ autoSave: false });

  test('Store settings saves theme changes when auto-save is off', async ({ owner }) => {
    const { page, api } = owner;
    await api.saveDraft({ components: ordered([hero('h', 'Saved draft title')]), theme: DEFAULT_THEME });
    await openBuilder(page, 1);
    const dialog = await openStoreSettings(page, 'Identity');
    await dialog.getByRole('button', { name: 'Forest', exact: true }).click();
    expect((await api.readDraft()).theme.fontFamily).toBe('Inter');
    await dialog.getByRole('button', { name: 'Save changes', exact: true }).click();
    await expect.poll(async () => (await api.readDraft()).theme.fontFamily).toBe('Roboto');
  });

  test('preview identifies the saved draft when the editor has unsaved changes', async ({ owner }) => {
    const { page, api, publicKey } = owner;
    await api.saveDraft({ components: ordered([hero('h', 'Saved draft title')]) });
    await openBuilder(page, 1);
    await clickEdit(page, page.getByRole('button', { name: 'Edit hero block' }));
    await page.getByLabel('Title', { exact: true }).fill('Unsaved draft title');
    const preview = page.getByRole('link', { name: 'Preview saved draft' });
    await expect(preview).toHaveAttribute('href', `${await storefrontUrl(api)}/preview`);
    await expect(page.getByText('Save changes to include them in the preview.')).toBeVisible();
    const popup = page.waitForEvent('popup');
    await preview.click();
    const previewPage = await popup;
    await expect(previewPage.getByRole('complementary', { name: 'Draft preview' })).toBeVisible();
    await expect(previewPage.getByRole('heading', { name: 'Saved draft title' })).toBeVisible();
    await expect(previewPage.getByRole('heading', { name: 'Unsaved draft title' })).toHaveCount(0);
    await previewPage.close();
    await page.getByRole('button', { name: 'Save and publish', exact: true }).click();
    await expect(page.getByRole('link', { name: 'Open store', exact: true })).toBeVisible();
    await page.goto(await storefrontUrl(api));
    await expect(page.getByRole('heading', { name: 'Unsaved draft title' })).toBeVisible();
    await expect(page.getByRole('complementary', { name: 'Draft preview' })).toHaveCount(0);
  });
});

test('a draft change shows in preview only, until Publish is clicked in the builder', async ({ owner }) => {
  const { page, api, publicKey } = owner;
  const { v1, v2 } = titles(publicKey);
  await api.saveDraft({ components: ordered([hero('h', v1)]) });
  const live = await storefrontUrl(api);
  const preview = `${live}/preview`;
  await api.publish();

  await openBuilder(page, 1);
  const openStore = page.getByRole('link', { name: 'Open store', exact: true });
  await expect(openStore).toHaveAttribute('href', live);
  await expect(openStore).toHaveAttribute('target', '_blank');
  const popupPromise = page.waitForEvent('popup');
  await openStore.click();
  const storefront = await popupPromise;
  await expect(storefront).toHaveURL(live);
  await expect(storefront.getByRole('heading', { name: v1, exact: true })).toBeVisible();
  await storefront.close();
  await editHeroTitle(page, api, v2);
  await expectShows(page, preview, v2, [v1]);
  await expect(page.getByText('Preview — this is your draft.')).toBeVisible();
  await expectShows(page, live, v1, [v2]);

  await openBuilder(page, 1);
  await page.getByRole('button', { name: 'Publish', exact: true }).click();
  await expect(page.getByText('Store published')).toBeVisible();
  await expect(page.getByRole('status').filter({ hasText: 'Last published:' })).toBeVisible();
  await expectShows(page, live, v2, [v1]);
  await expectShows(page, preview, v2, [v1]);
});

test('an edit made after publishing does not change the public page', async ({ owner }) => {
  const { page, api, publicKey } = owner;
  const { v1, v2, v3 } = titles(publicKey);
  await api.saveDraft({ components: ordered([hero('h', v1)]) });
  const live = await storefrontUrl(api);
  const preview = `${live}/preview`;

  // Never published: the live address says so, even though the draft has content.
  await page.goto(live);
  await expect(page.getByText("This store hasn't been set up yet.")).toBeVisible();
  await expect(page.getByText(v1)).toHaveCount(0);

  await openBuilder(page, 1);
  await expect(page.getByText('Not published yet')).toBeVisible();
  await expect(page.getByRole('link', { name: 'Open store', exact: true })).toHaveCount(0);
  await editHeroTitle(page, api, v2);
  await page.getByRole('button', { name: 'Publish', exact: true }).click();
  await expect(page.getByText('Store published')).toBeVisible();
  await expect(page.getByRole('link', { name: 'Open store', exact: true })).toHaveAttribute('href', live);
  await expect.poll(async () => {
    const c = (await api.readPublic()).layout[0];
    return c?.type === 'HERO' ? c.props.title : undefined;
  }).toBe(v2);

  await editHeroTitle(page, api, v3);
  await expectShows(page, live, v2, [v1, v3]);
  await expectShows(page, preview, v3, [v1, v2]);
  // A reload of the live page still shows the published version.
  await page.goto(live);
  await page.reload();
  await expect(page.getByRole('heading', { name: v2, exact: true })).toBeVisible();
  await expect(page.getByText(v3, { exact: true })).toHaveCount(0);
});

test('an unknown page address says it could not be found and links home', async ({ owner }) => {
  const { page, api, publicKey } = owner;
  const { v1 } = titles(publicKey);
  await api.saveDraft({
    components: ordered([hero('h', v1)]),
    pages: [storePage('p-about', 'About', 'about', ordered([hero('a', 'About hero')]))],
  });
  await api.publish();

  for (const base of [await storefrontUrl(api), `${await storefrontUrl(api)}/preview`]) {
    // A page that exists loads, so the store itself is fine.
    await page.goto(`${base}/about`);
    await expect(page.getByRole('heading', { name: 'About hero' })).toBeVisible();

    await page.goto(`${base}/no-such-page`);
    await expect(page.getByText("We couldn't find that page.")).toBeVisible();
    await expect(page.getByText('About hero')).toHaveCount(0);
    const home = page.getByRole('link', { name: 'Back to home' });
    await expect(home).toHaveAttribute('href', base);
    await home.click();
    await expect(page).toHaveURL(base);
    await expect(page.getByRole('heading', { name: v1, exact: true })).toBeVisible();
  }
});
