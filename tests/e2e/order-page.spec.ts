import AxeBuilder from '@axe-core/playwright';
import type { Page } from '@playwright/test';
import { expect, test } from './fixtures';
import { formatViolations, WCAG_TAGS } from './helpers/axe';
import { noHorizontalOverflow } from './helpers/layout';
import { addToCartButton, cartLink, newIdentity, publishShop, signInShopper } from './helpers/shopper';
import type { StoreApi } from './helpers/store';
import { storefrontUrl } from './helpers/store';

const MUG = { name: 'Mug', priceAmount: 2.5, inventory: 5 };

// Places one order with a pin (via the browser's location) in a store themed with `primaryColor`.
async function placePinnedOrder(owner: { page: Page; api: StoreApi; publicKey: string }, primaryColor: string) {
  const { page, api, publicKey } = owner;
  await api.saveDraft({ theme: { ...(await api.readDraft()).theme, primaryColor } });
  await publishShop(api, [MUG]);
  await page.goto(await storefrontUrl(api));
  await addToCartButton(page, 'Mug').click();
  await expect(cartLink(page, 1)).toBeVisible();
  await signInShopper(page, newIdentity());
  await page.goto(`${await storefrontUrl(api)}/checkout`);
  await page.context().grantPermissions(['geolocation']);
  await page.context().setGeolocation({ latitude: 10.3157, longitude: 123.8854 });
  await page.getByLabel('Phone').fill('+63 917 123 4567');
  await page.getByLabel('Delivery address').fill('12 Mango St, Cebu City');
  await page.getByRole('button', { name: 'Add a map pin (optional)' }).click();
  await page.getByRole('button', { name: 'Use my location' }).click();
  await expect(page.getByText('✓ Pin added')).toBeVisible();
  await page.getByRole('button', { name: 'Place order' }).click();
  await expect(page.getByRole('heading', { level: 1, name: 'Order #1 placed' })).toBeVisible();
}

test('the order page leads with payment, follows the order with a progress bar, and shows the delivery pin', async ({ owner }) => {
  const { page } = owner;
  await placePinnedOrder(owner, '#0d9488');
  const progress = page.getByRole('list', { name: 'Order progress' });
  await expect(progress.getByRole('listitem')).toHaveText(['✓Placed (done)', 'Pay (current step)', 'Fulfilled (not yet)']);
  await expect(progress.locator('[aria-current="step"]')).toContainText('Pay');
  const delivery = page.getByRole('region', { name: 'Delivery' });
  await expect(delivery.getByRole('img', { name: 'Delivery location' })).toBeVisible();
  await expect(delivery.getByRole('link', { name: 'Open in OpenStreetMap' })).toHaveAttribute('href', 'https://www.openstreetmap.org/?mlat=10.3157&mlon=123.8854#map=17/10.3157/123.8854');
  const pay = await page.getByRole('region', { name: 'Pay with Stellar' }).boundingBox();
  const items = await page.getByRole('region', { name: 'Items' }).boundingBox();
  expect(pay && items).toBeTruthy();
  if (page.viewportSize()!.width >= 768) expect(items!.x).toBeGreaterThanOrEqual(pay!.x + pay!.width);
  else expect(pay!.y + pay!.height).toBeLessThanOrEqual(items!.y);
  await expect(page.getByRole('region', { name: 'Items' })).toContainText('Total: 2.50 XLM');
});

// Review focus: a very light and a very dark store colour both stay readable.
for (const color of ['#facc15', '#111827']) {
  test(`the order page with store colour ${color} has no axe violations in light and dark and never overflows`, async ({ owner }) => {
    const { page } = owner;
    await placePinnedOrder(owner, color);
    await expect(page.getByRole('img', { name: 'Delivery location' })).toBeVisible();
    for (const scheme of ['light', 'dark'] as const) {
      await page.emulateMedia({ colorScheme: scheme });
      const results = await new AxeBuilder({ page }).include('section').withTags(WCAG_TAGS).analyze();
      expect(formatViolations(results.violations), `${color} ${scheme}`).toEqual([]);
      expect(await noHorizontalOverflow(page)).toBe(true);
    }
  });
}
