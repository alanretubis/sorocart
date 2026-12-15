import AxeBuilder from '@axe-core/playwright';
import { formatViolations, WCAG_TAGS } from './helpers/axe';
import { test, expect } from './fixtures';
import { STORE_TEMPLATES } from '../../src/lib/templates';
import { shortAddress } from '../../src/lib/shortAddress';
import { noHorizontalOverflow, setColorScheme } from './helpers/layout';
import { reviewShot } from './helpers/review-shots';

const hero = 'Build your own online store in minutes';

test('visitors see the sections, template collection and wallet help', async ({ page }) => {
  await page.goto('/');
  await expect(page.getByRole('heading', { level: 1 })).toHaveText(hero);
  for (const title of ['How it works', 'Start from a template', 'Everything you need', 'New to wallets?']) {
    await expect(page.getByRole('heading', { name: title, exact: true })).toBeVisible();
  }
  await expect(page.getByRole('banner').getByRole('button', { name: 'Sign in' })).toBeVisible();
  const choices = page.locator('#sign-in');
  await expect(choices.getByRole('link', { name: 'Continue with Google' })).toBeVisible();
  await expect(choices.getByRole('button', { name: 'Email me a code' })).toBeVisible();
  await expect(choices.getByRole('button', { name: 'Connect a wallet' })).toBeVisible();
  for (const template of STORE_TEMPLATES.filter((t) => t.id !== 'blank')) {
    await expect(page.locator('#templates').getByRole('heading', { name: template.name, exact: true })).toBeVisible();
  }
  await expect(page.getByRole('link', { name: /Get the Varial extension/ })).toHaveAttribute('href', 'https://www.varialwallet.com/');
  expect(await noHorizontalOverflow(page)).toBe(true);
});

test('header anchors navigate and skip link focuses main', async ({ page }, info) => {
  await page.goto('/');
  await expect(page.getByRole('heading', { name: hero })).toBeVisible();
  await page.keyboard.press('Tab');
  await expect(page.getByRole('link', { name: 'Skip to content' })).toBeFocused();
  await page.keyboard.press('Enter');
  await expect(page.getByRole('main')).toBeFocused();
  if (info.project.name === 'desktop') {
    for (const [name, id] of [['How it works', 'how-it-works'], ['Templates', 'templates'], ['Features', 'features']]) {
      await page.getByRole('banner').getByRole('link', { name, exact: true }).click();
      await expect(page).toHaveURL(new RegExp(`#${id}$`));
      await expect(page.locator(`#${id} h2`)).toBeInViewport();
    }
  }
});

test('missing Varial reports an error and allows another attempt', async ({ page }) => {
  await page.goto('/');
  const connect = page.locator('#sign-in').getByRole('button', { name: 'Connect a wallet' });
  await connect.click();
  await expect(page.getByRole('banner').getByRole('alert')).toContainText(/Varial wallet not found/, { timeout: 15000 });
  await expect(page.getByRole('banner').getByRole('alert').getByRole('link', { name: /Install Varial/ })).toHaveAttribute('href', 'https://www.varialwallet.com/');
  await expect(page.getByRole('banner').getByRole('alert').getByRole('button', { name: "I've installed it" })).toBeVisible();
  for (const scheme of ['light', 'dark'] as const) {
    await setColorScheme(page, scheme);
    const results = await new AxeBuilder({ page }).include('header').withTags(WCAG_TAGS).analyze();
    expect(formatViolations(results.violations), `install prompt (${scheme})`).toEqual([]);
  }
  await setColorScheme(page, 'light');
  await expect(connect).toBeEnabled();
  await connect.click();
  await expect(connect).toBeEnabled({ timeout: 15000 });
  await expect(page.locator('[data-cta]').first().getByRole('alert')).toBeVisible();
});

test('a stored session never inserts the landing page, including on reload', async ({ owner }) => {
  const { page } = owner;
  await page.addInitScript(() => {
    const observation = { sawLanding: false };
    Object.defineProperty(window, 'landingObservation', { value: observation });
    new MutationObserver((records) => {
      if (records.some((record) => Array.from(record.addedNodes).some((node) =>
        node instanceof Element && (node.matches('[data-landing]') || node.querySelector('[data-landing]')),
      ))) observation.sawLanding = true;
    }).observe(document, { childList: true, subtree: true });
  });
  for (let visit = 0; visit < 2; visit++) {
    await page.goto('/');
    await expect(page.getByRole('heading', { name: 'Editing: Home' })).toBeVisible();
    expect(await page.evaluate(() => (window as unknown as { landingObservation: { sawLanding: boolean } }).landingObservation.sawLanding)).toBe(false);
    await expect(page.locator('[data-landing]')).toHaveCount(0);
  }
});

test('wallet menu supports keyboard, clipboard and disconnect', async ({ owner }) => {
  const { page, publicKey } = owner;
  await page.addInitScript(() => {
    Object.defineProperty(navigator, 'clipboard', { configurable: true, value: {
      writeText: async (value: string) => { document.documentElement.dataset.copiedAddress = value; },
    } });
  });
  await page.goto('/');
  const chip = page.getByRole('banner').getByRole('button', { name: shortAddress(publicKey) });
  await expect(chip).toBeVisible();
  await chip.focus();
  await page.keyboard.press('ArrowDown');
  await expect(page.getByRole('menuitem', { name: 'Copy address' })).toBeFocused();
  await page.keyboard.press('ArrowDown');
  await expect(page.getByRole('menuitem', { name: 'Account settings' })).toBeFocused();
  await page.keyboard.press('ArrowDown');
  await expect(page.getByRole('menuitem', { name: 'Sign out' })).toBeFocused();
  await page.keyboard.press('Escape');
  await expect(chip).toBeFocused();
  await expect(chip).toHaveAttribute('aria-expanded', 'false');
  await chip.click();
  await page.getByRole('menuitem', { name: 'Copy address' }).click();
  await expect(page.getByRole('banner').getByRole('status')).toHaveText('Address copied');
  await expect(page.locator('html')).toHaveAttribute('data-copied-address', publicKey);
  await chip.click();
  await page.getByRole('menuitem', { name: 'Sign out' }).click();
  await expect(page.getByRole('heading', { name: hero })).toBeVisible();
  await expect(page.getByRole('main')).toBeFocused();
});

test('landing header fits one row in both themes', async ({ page }) => {
  await page.goto('/');
  await expect(page.getByRole('heading', { name: hero })).toBeVisible();
  for (const scheme of ['light', 'dark']) {
    if (scheme === 'dark') await page.getByRole('button', { name: 'Toggle dark mode' }).click();
    const boxes = await Promise.all([
      page.getByRole('banner').getByRole('link', { name: 'SoroCart' }).boundingBox(),
      page.getByRole('button', { name: 'Toggle dark mode' }).boundingBox(),
      page.getByRole('banner').getByRole('button', { name: 'Sign in' }).boundingBox(),
    ]);
    for (const box of boxes) {
      expect(box).not.toBeNull();
      expect(box!.x).toBeGreaterThanOrEqual(0);
      expect(box!.x + box!.width).toBeLessThanOrEqual(page.viewportSize()!.width);
    }
    const centres = boxes.map((box) => box!.y + box!.height / 2);
    expect(Math.max(...centres) - Math.min(...centres)).toBeLessThan(4);
    expect(await noHorizontalOverflow(page)).toBe(true);
    await reviewShot(page, `landing-${scheme}`);
  }
});

test('connected header and builder fit without sideways scrolling', async ({ owner }) => {
  const { page, publicKey } = owner;
  await page.goto('/');
  await expect(page.getByRole('heading', { name: 'Editing: Home' })).toBeVisible();
  expect(await noHorizontalOverflow(page)).toBe(true);
  await reviewShot(page, 'landing-connected-builder');
  await page.getByRole('button', { name: shortAddress(publicKey) }).click();
  await expect(page.getByRole('menu', { name: 'Account' })).toBeVisible();
  expect(await noHorizontalOverflow(page)).toBe(true);
  await reviewShot(page, 'landing-wallet-menu');
});

for (const storage of ['blocked', 'corrupt'] as const) {
  test(`${storage} storage still lets a visitor use the landing page`, async ({ page }) => {
    await page.addInitScript((mode) => {
      if (mode === 'blocked') {
        Object.defineProperty(window, 'localStorage', { configurable: true, get: () => { throw new Error('Storage blocked'); } });
      } else window.localStorage.setItem('sorocart-auth-storage', '{invalid JSON');
    }, storage);
    await page.goto('/');
    await expect(page.getByRole('heading', { name: hero })).toBeVisible();
    await expect(page.getByRole('main')).not.toHaveAttribute('aria-busy');
    await expect(page.getByRole('banner').getByRole('button', { name: 'Sign in' })).toBeEnabled();
  });
}
