import { expect, test } from './fixtures';
import { clickEdit, hero, openBuilder } from './helpers/blocks';
import { closeStoreSettings, openStoreSettings, storePage } from './helpers/builder';
import { storefrontUrl } from './helpers/store';

test('publishes a shared footer and optional hero slides from the owner editor', async ({ owner }) => {
  const { page, api, publicKey } = owner;
  await api.saveDraft({ components: [hero('h', 'Welcome')], pages: [storePage('about', 'About', 'about')] });
  await api.publish();
  await openBuilder(page, 1, { openBlocks: false });

  const settings = await openStoreSettings(page, 'Storefront');
  await settings.getByRole('switch', { name: 'Shared footer' }).click();
  await settings.getByLabel('Copyright', { exact: true }).fill('© Cedar Studio');
  await closeStoreSettings(page);
  await page.locator('[data-builder-store-menu][open] > summary').click();

  const editHero = page.getByRole('button', { name: 'Edit hero block' });
  await clickEdit(page, editHero);
  await expect(editHero).toHaveAttribute('aria-expanded', 'true');
  await page.getByRole('button', { name: 'Add slide', exact: true }).click();
  await page.getByLabel('Slide title', { exact: true }).fill('New collection');
  await expect.poll(async () => {
    const draft = await api.readDraft();
    const heroBlock = draft.components.find((block) => block.type === 'HERO');
    return [draft.theme.sharedFooter?.copyright, heroBlock?.props.slides?.[0]?.title];
  }).toEqual(['© Cedar Studio', 'New collection']);

  await page.goto(await storefrontUrl(api));
  await expect(page.getByText('© Cedar Studio')).toHaveCount(0);
  await expect(page.getByRole('button', { name: 'Next slide' })).toHaveCount(0);

  await api.publish();
  await page.reload();
  await expect(page.getByRole('contentinfo')).toContainText('© Cedar Studio');
  await expect(page.getByRole('heading', { name: 'Welcome' })).toBeVisible();
  await page.getByRole('button', { name: 'Next slide' }).click();
  await expect(page.getByRole('heading', { name: 'New collection' })).toBeVisible();
  await page.getByRole('button', { name: 'Previous slide' }).click();
  await expect(page.getByRole('heading', { name: 'Welcome' })).toBeVisible();
  await page.goto(`${await storefrontUrl(api)}/about`);
  await expect(page.getByRole('contentinfo')).toContainText('© Cedar Studio');
});

test('lets shoppers browse categories and combine stock, sale and sort controls', async ({ owner }) => {
  const { page, api, publicKey } = owner;
  await api.saveDraft({
    components: [hero('h', 'Welcome')],
    navigation: { style: 'header', brand: 'Cedar Studio', links: [] },
  });
  await api.addProduct({ name: 'Sold mug', category: 'Mugs', inventory: 0, priceAmount: 5, compareAtPrice: 8 });
  await api.addProduct({ name: 'Sale mug', category: 'Mugs', inventory: 1, priceAmount: 3, compareAtPrice: 7 });
  await api.addProduct({ name: 'Regular mug', category: 'Mugs', inventory: 1, priceAmount: 6 });
  await api.addProduct({ name: 'Hat', category: 'Hats', inventory: 1 });
  await openBuilder(page, 1);
  const settings = await openStoreSettings(page, 'Storefront');
  await settings.getByRole('switch', { name: 'Show category links' }).click();
  await expect.poll(async () => (await api.readDraft()).theme.showCategoryLinks).toBe(true);
  await api.publish();

  await page.goto(await storefrontUrl(api));
  const departments = page.getByRole('list', { name: 'Shop by category' });
  await expect(departments.getByRole('link', { name: 'All products' })).toBeVisible();
  await departments.getByRole('link', { name: 'Mugs' }).click();
  await expect(page.getByLabel('Category', { exact: true })).toHaveValue('mugs');
  await expect(page.getByText('Regular mug', { exact: true })).toBeVisible();
  await expect(page.getByText('Hat', { exact: true })).toHaveCount(0);

  await page.getByRole('checkbox', { name: 'In stock only' }).check();
  await page.getByRole('checkbox', { name: 'On sale only' }).check();
  await page.getByLabel('Sort by').selectOption('newest');
  await page.getByRole('button', { name: 'Apply', exact: true }).click();
  await expect(page.getByText('Sale mug', { exact: true })).toBeVisible();
  await expect(page.getByText('Sold mug', { exact: true })).toHaveCount(0);
  await expect(page.getByText('Regular mug', { exact: true })).toHaveCount(0);
  await expect(page.getByLabel('Sort by')).toHaveValue('newest');
});
