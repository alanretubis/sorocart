import type { Page } from '@playwright/test';
import { expect, test } from './fixtures';
import { clickEdit, openBuilder, ordered, publicGrid, textBlock } from './helpers/blocks';
import { storePage } from './helpers/builder';
import { storefrontUrl } from './helpers/store';

const ABOUT = storePage('about-id', 'About us', 'about-us');

/** Opens a block's settings; a block just added from the palette may already have them open. */
async function openSettings(page: Page, name: string): Promise<void> {
  const edit = page.getByRole('button', { name: `Edit ${name} block` });
  if ((await edit.getAttribute('aria-expanded')) !== 'true') await clickEdit(page, edit);
  await expect(edit).toHaveAttribute('aria-expanded', 'true');
}

test('a button and a divider can be added, edited, published and seen', async ({ owner }) => {
  const { page, api, publicKey } = owner;
  await api.saveDraft({ pages: [ABOUT] });
  await openBuilder(page, 0);

  await page.getByRole('button', { name: 'Add Button' }).click();
  await openSettings(page, 'button');
  await page.getByLabel('Button label', { exact: true }).fill('Read about us');
  await page.getByRole('combobox', { name: 'Link' }).click();
  await page.getByRole('option', { name: 'About us' }).click();
  await expect
    .poll(async () => {
      const [first] = (await api.readDraft()).components;
      return first?.type === 'BUTTON' ? [first.props.label, first.props.link] : null;
    })
    .toEqual(['Read about us', { kind: 'page', pageId: 'about-id' }]);

  await page.getByRole('button', { name: 'Add Divider' }).click();
  await expect(page.getByRole('button', { name: 'Edit divider block' })).toBeVisible();
  await expect
    .poll(async () => (await api.readDraft()).components.map((c) => c.type))
    .toEqual(['BUTTON', 'DIVIDER']);

  await page.getByRole('button', { name: 'Publish', exact: true }).click();
  await expect(page.getByText('Store published')).toBeVisible();

  await page.goto(await storefrontUrl(api));
  const link = page.getByRole('link', { name: 'Read about us' });
  await expect(link).toBeVisible();
  await expect(link).toHaveAttribute('href', `${await storefrontUrl(api)}/about-us`);
  const rule = page.locator('hr[aria-hidden="true"]');
  await expect(rule).toHaveCount(1);
  // The rule is decorative: screen readers do not meet it.
  await expect(page.getByRole('separator')).toHaveCount(0);
  const overflow = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
  expect(overflow).toBeLessThanOrEqual(0);
});

/** The expanded state the browser reports to assistive technology for the control named `name`, read from its accessibility tree. */
async function expandedState(page: Page, name: string): Promise<boolean | null> {
  const cdp = await page.context().newCDPSession(page);
  try {
    const { nodes } = await cdp.send('Accessibility.getFullAXTree');
    const node = nodes.find((n) => n.name?.value === name && n.properties?.some((p) => p.name === 'expanded'));
    const prop = node?.properties?.find((p) => p.name === 'expanded');
    return prop ? prop.value.value === true : null;
  } finally {
    await cdp.detach();
  }
}

const faqItems = (n: number) => Array.from({ length: n }, (_, i) => ({ id: `q${i}`, question: `Question ${i + 1}?`, answer: `Answer ${i + 1}.` }));

test('a feature strip, an FAQ and testimonials can be added, edited, published and seen', async ({ owner }) => {
  const { page, api, publicKey } = owner;
  await openBuilder(page, 0);

  await page.getByRole('button', { name: 'Add Feature Strip' }).click();
  await openSettings(page, 'feature strip');
  await page.getByLabel('Title', { exact: true }).first().fill('Free shipping');
  await page.getByRole('button', { name: 'Remove feature 3' }).click();
  await page.getByRole('button', { name: 'Remove feature 2' }).click();

  await page.getByRole('button', { name: 'Add FAQ' }).click();
  await openSettings(page, 'faq');
  await page.getByLabel('Question', { exact: true }).first().fill('Do you ship abroad?');
  await page.getByLabel('Answer', { exact: true }).first().fill('Yes.\nTo most places.');

  await page.getByRole('button', { name: 'Add Testimonials' }).click();
  await openSettings(page, 'testimonials');
  await page.getByLabel('Quote', { exact: true }).first().fill('<b>Superb</b> service');
  await page.getByRole('list').filter({ has: page.getByLabel('Quote', { exact: true }) }).getByLabel('Name', { exact: true }).first().fill('Ada');
  await page.getByLabel('Place', { exact: true }).first().fill('Oslo');

  await expect
    .poll(async () => {
      const d = await api.readDraft();
      const [s, f, t] = d.components;
      return [
        s?.type === 'FEATURE_STRIP' && s.props.items.map((i) => i.title),
        f?.type === 'FAQ' && f.props.items[0]?.question,
        t?.type === 'TESTIMONIALS' && [t.props.items[0]?.quote, t.props.items[0]?.name, t.props.items[0]?.place],
      ];
    })
    .toEqual([['Free shipping'], 'Do you ship abroad?', ['<b>Superb</b> service', 'Ada', 'Oslo']]);

  await page.getByRole('button', { name: 'Publish', exact: true }).click();
  await expect(page.getByText('Store published')).toBeVisible();

  await page.goto(await storefrontUrl(api));
  await expect(page.getByRole('heading', { name: 'Free shipping' })).toBeVisible();
  await expect(page.getByRole('heading', { name: 'Frequently asked questions' })).toBeVisible();
  const details = page.locator('details');
  await expect(details.first()).not.toHaveAttribute('open', '');
  await details.first().locator('summary').click();
  await expect(details.first()).toHaveAttribute('open', '');
  await expect(page.getByText('To most places.')).toBeVisible();
  // Owner text is text: the tags are shown, not applied.
  await expect(page.locator('blockquote').first()).toContainText('<b>Superb</b> service');
  await expect(page.locator('blockquote b')).toHaveCount(0);
  await expect(page.locator('blockquote footer').first()).toHaveText('Ada, Oslo');
  const overflow = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
  expect(overflow).toBeLessThanOrEqual(0);
});

test('FAQ answers open and close with the keyboard (Enter and Space on the summary) and the open state is exposed', async ({ owner }) => {
  const { page, api, publicKey } = owner;
  await api.saveDraft({ components: [{ id: 'f', position: 0, type: 'FAQ', props: { heading: 'Help', items: faqItems(2) } }] });
  await api.publish();
  await page.goto(await storefrontUrl(api));
  const first = page.locator('details').first();
  const summary = first.locator('summary');
  await expect(summary).toBeVisible();
  await summary.focus();
  await expect(first).not.toHaveAttribute('open', '');
  expect(await expandedState(page, 'Question 1?')).toBe(false);
  await page.keyboard.press('Enter');
  await expect(first).toHaveAttribute('open', '');
  await expect(page.getByText('Answer 1.')).toBeVisible();
  // The accessibility tree reports the disclosure as expanded, and as collapsed once closed.
  expect(await expandedState(page, 'Question 1?')).toBe(true);
  await page.keyboard.press('Space');
  await expect(first).not.toHaveAttribute('open', '');
  expect(await expandedState(page, 'Question 1?')).toBe(false);
  await expect(page.getByText('Answer 1.')).toBeHidden();
  await page.keyboard.press('Space');
  await expect(first).toHaveAttribute('open', '');
  await page.keyboard.press('Enter');
  await expect(first).not.toHaveAttribute('open', '');
});

test('an item added past the limit is impossible in the UI and rejected by the API', async ({ owner }) => {
  const { page, api } = owner;
  const block = (items: unknown[]) => [{ id: 'f', position: 0, type: 'FAQ', props: { heading: 'Help', items } }];
  await api.saveDraft({ components: block(faqItems(12)) as never });
  await openBuilder(page, 1);
  await openSettings(page, 'faq');
  await expect(page.getByRole('button', { name: 'Add question' })).toBeDisabled();
  await expect(page.getByText('Limit of 12 reached')).toBeVisible();
  const refused = await api.saveLayoutRaw(block(faqItems(13)));
  expect(refused.status).toBe(400);
  expect(refused.error).toBe('layout: faq has more than 12 items');
  const [stored] = (await api.readDraft()).components;
  expect(stored?.type === 'FAQ' && stored.props.items).toHaveLength(12);
});

test('reordering FAQ items changes the order on the public page', async ({ owner }) => {
  const { page, api, publicKey } = owner;
  await api.saveDraft({ components: [{ id: 'f', position: 0, type: 'FAQ', props: { heading: 'Help', items: faqItems(3) } }] });
  await openBuilder(page, 1);
  await openSettings(page, 'faq');
  await page.getByRole('button', { name: 'Drag to reorder question 1' }).focus();
  await page.keyboard.press('Space');
  await page.keyboard.press('ArrowDown');
  await page.keyboard.press('Space');
  await expect
    .poll(async () => {
      const [f] = (await api.readDraft()).components;
      return f?.type === 'FAQ' ? f.props.items.map((i) => i.id) : null;
    })
    .toEqual(['q1', 'q0', 'q2']);
  await page.getByRole('button', { name: 'Publish', exact: true }).click();
  await expect(page.getByText('Store published')).toBeVisible();
  await page.goto(await storefrontUrl(api));
  await expect(page.locator('details summary')).toHaveText(['Question 2?', 'Question 1?', 'Question 3?']);
});

const notice = (id: string, text: string, tone: 'info' | 'promo' | 'alert' = 'promo') =>
  ({ id, position: 0, type: 'NOTICE_BANNER' as const, props: { text, link: null, linkLabel: '', tone, dismissible: true } });

test('a notice banner can be added, edited, published and dismissed; it returns in a new browser context', async ({ owner, browser, baseURL }) => {
  const { page, api, publicKey } = owner;
  await api.saveDraft({ pages: [ABOUT] });
  await openBuilder(page, 0);

  await page.getByRole('button', { name: 'Add Notice Banner' }).click();
  await openSettings(page, 'notice banner');
  await page.getByLabel('Text', { exact: true }).fill('Sale ends <b>Friday</b>');
  await page.getByLabel('Link label', { exact: true }).fill('See the sale');
  await page.getByRole('combobox', { name: 'Link' }).click();
  await page.getByRole('option', { name: 'About us' }).click();
  await page.getByRole('combobox', { name: 'Tone' }).click();
  await page.getByRole('option', { name: 'Alert' }).click();
  await expect
    .poll(async () => {
      const [n] = (await api.readDraft()).components;
      return n?.type === 'NOTICE_BANNER' ? [n.props.text, n.props.linkLabel, n.props.link, n.props.tone] : null;
    })
    .toEqual(['Sale ends <b>Friday</b>', 'See the sale', { kind: 'page', pageId: 'about-id' }, 'alert']);
  const blockId = (await api.readDraft()).components[0].id;

  // The canvas never offers dismissal.
  await expect(page.getByRole('button', { name: 'Dismiss notice' })).toHaveCount(0);

  // A text block gives the public page something to wait for after a reload.
  await api.saveDraft({ components: ordered([...(await api.readDraft()).components, textBlock('t', 'Welcome')]) });
  await api.publish();

  await page.goto(await storefrontUrl(api));
  const region = page.locator('[data-notice]');
  await expect(region).toContainText('Sale ends <b>Friday</b>');
  await expect(region.locator('b')).toHaveCount(0);
  await expect(region.getByRole('link', { name: 'See the sale' })).toHaveAttribute('href', `${await storefrontUrl(api)}/about-us`);

  await page.getByRole('button', { name: 'Dismiss notice' }).click();
  await expect(region).toHaveCount(0);
  expect(await page.evaluate((k) => window.sessionStorage.getItem(k), `sorocart-notice-dismissed:${publicKey}:${blockId}`)).not.toBeNull();
  await page.reload();
  await expect(page.getByRole('heading', { name: 'Welcome' })).toBeVisible();
  await expect(region).toHaveCount(0);

  // A new browser context is a new session: the notice is back.
  const fresh = await browser.newContext({ baseURL });
  try {
    const other = await fresh.newPage();
    await other.goto(await storefrontUrl(api));
    await expect(other.locator('[data-notice][data-dismissal-checked="true"]')).toBeVisible();
  } finally {
    await fresh.close();
  }
});

test('the dismissal is scoped by store and by block', async ({ owner }) => {
  const { page, api, publicKey } = owner;
  await api.saveDraft({ components: [{ ...notice('n1', 'Scoped notice'), position: 0 }] });
  await api.publish();
  await page.goto(await storefrontUrl(api));
  await expect(page.getByText('Scoped notice')).toBeVisible();
  await page.evaluate((k) => {
    window.sessionStorage.setItem('sorocart-notice-dismissed:GOTHERSTORE:n1', '1');
    window.sessionStorage.setItem(`sorocart-notice-dismissed:${k}:other-block`, '1');
  }, publicKey);
  await page.reload();
  await expect(page.locator('[data-notice][data-dismissal-checked="true"]')).toBeVisible();
  await expect(page.getByText('Scoped notice')).toBeVisible();
  await page.evaluate((k) => window.sessionStorage.setItem(`sorocart-notice-dismissed:${k}:n1`, '1'), publicKey);
  await page.reload();
  await expect(page.getByText('Scoped notice')).toBeHidden();
});

test('two banners on one page dismiss independently', async ({ owner }) => {
  const { page, api, publicKey } = owner;
  await api.saveDraft({ components: [{ ...notice('n1', 'First notice', 'info'), position: 0 }, { ...notice('n2', 'Second notice', 'alert'), position: 1 }] });
  await api.publish();
  await page.goto(await storefrontUrl(api));
  await expect(page.getByText('First notice')).toBeVisible();
  await expect(page.getByText('Second notice')).toBeVisible();
  await page.locator('[data-notice]').filter({ hasText: 'First notice' }).getByRole('button', { name: 'Dismiss notice' }).click();
  await expect(page.getByText('First notice')).toHaveCount(0);
  await expect(page.getByText('Second notice')).toBeVisible();
  await page.reload();
  await expect(page.locator('[data-notice][data-dismissal-checked="true"]').filter({ hasText: 'Second notice' })).toBeVisible();
  await expect(page.getByText('First notice')).toHaveCount(0);
});

test('dismissing a banner with the keyboard moves focus to the next focusable element, not the page body', async ({ owner }) => {
  const { page, api, publicKey } = owner;
  await api.saveDraft({ components: [{ ...notice('n1', 'First notice', 'info'), position: 0 }, { ...notice('n2', 'Second notice', 'alert'), position: 1 }] });
  await api.publish();
  await page.goto(await storefrontUrl(api));
  const first = page.locator('[data-notice]').filter({ hasText: 'First notice' });
  await expect(first.locator('xpath=self::*[@data-dismissal-checked="true"]')).toBeVisible();
  const dismiss = first.getByRole('button', { name: 'Dismiss notice' });
  for (let i = 0; i < 30 && !(await dismiss.evaluate((el) => el === document.activeElement)); i++) await page.keyboard.press('Tab');
  await expect(dismiss).toBeFocused();
  await page.keyboard.press('Enter');
  await expect(first).toHaveCount(0);
  const second = page.locator('[data-notice]').filter({ hasText: 'Second notice' }).getByRole('button', { name: 'Dismiss notice' });
  await expect(second).toBeFocused();
  expect(await page.evaluate(() => document.activeElement === document.body)).toBe(false);
});

const grid = (kind: 'PRODUCT_GRID') => ({ id: 'pg', position: 0, type: kind, props: { heading: 'Shop', showSearch: true, columns: 3 as const } });

test('dismissing a banner with a pointer does not focus the search box or scroll the page', async ({ owner }) => {
  const { page, api, publicKey } = owner;
  await api.addProduct({ name: 'Coffee mug', description: 'A mug.', priceAmount: 5, inventory: 3 });
  await api.saveDraft({
    components: ordered([
      notice('n1', 'Pointer notice'),
      grid('PRODUCT_GRID'),
      ...Array.from({ length: 6 }, (_, i) => textBlock(`t${i}`, `Filler ${i}`, { minHeight: 'lg' })),
    ]),
  });
  await api.publish();
  await page.goto(await storefrontUrl(api));
  const banner = page.locator('[data-notice][data-dismissal-checked="true"]');
  await expect(banner).toBeVisible();
  await expect(page.getByLabel('Search products')).toBeVisible();
  const before = await page.evaluate(() => window.scrollY);
  await banner.getByRole('button', { name: 'Dismiss notice' }).click();
  await expect(page.getByText('Pointer notice')).toHaveCount(0);
  await expect(page.getByLabel('Search products')).not.toBeFocused();
  expect(await page.evaluate(() => document.activeElement?.tagName)).not.toBe('INPUT');
  expect(await page.evaluate(() => window.scrollY)).toBe(before);
});

test('a block that renders nothing leaves no cell and no row gap', async ({ owner }) => {
  const { page, api, publicKey } = owner;
  const noLink = { id: 'bt', position: 0, type: 'BUTTON' as const, props: { label: 'Unusable', link: null, style: 'solid' as const, size: 'md' as const, align: 'center' as const } };
  await api.saveDraft({ components: ordered([notice('n1', 'Vanishing notice'), noLink, textBlock('t', 'Visible block')]) });
  await api.publish();
  await page.goto(await storefrontUrl(api));
  const cells = publicGrid(page).locator('> div:visible');
  await expect(page.locator('[data-notice][data-dismissal-checked="true"]')).toBeVisible();
  await expect(cells).toHaveCount(2);
  await page.getByRole('button', { name: 'Dismiss notice' }).click();
  await expect(cells).toHaveCount(1);
  const gridBox = await publicGrid(page).boundingBox();
  const cellBox = await cells.first().boundingBox();
  expect(gridBox && cellBox && Math.abs(cellBox.y - gridBox.y)).toBeLessThanOrEqual(1);
});

const PNG_1X1 = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==', 'base64');
const GOOD_IMAGE = 'https://images.test/good.png';
const BROKEN_IMAGE = 'https://images.test/broken.png';

/** Serves the good image and a 404 for the broken one; register before navigating. */
async function serveGalleryImages(page: Page): Promise<void> {
  await page.route('https://images.test/**', (route) =>
    route.request().url().endsWith('/broken.png') ? route.fulfill({ status: 404 }) : route.fulfill({ status: 200, contentType: 'image/png', body: PNG_1X1 }),
  );
}

const galleryBlock = (images: { id: string; imageUrl: string; alt: string }[], heading = 'Lookbook') =>
  ({ id: 'g', position: 0, type: 'GALLERY' as const, props: { heading, images, columns: 3 as const } });

test('a gallery shows its images, skips a broken one\'s image and shows its alt text', async ({ owner }) => {
  const { page, api, publicKey } = owner;
  await serveGalleryImages(page);
  await api.saveDraft({
    components: ordered([
      galleryBlock([
        { id: 'a', imageUrl: GOOD_IMAGE, alt: 'A good photo' },
        { id: 'b', imageUrl: BROKEN_IMAGE, alt: 'A missing photo' },
      ]),
    ]),
  });
  await api.publish();
  await page.goto(await storefrontUrl(api));
  await expect(page.getByRole('heading', { name: 'Lookbook' })).toBeVisible();
  const good = page.getByRole('img', { name: 'A good photo' });
  await expect(good).toBeVisible();
  await expect(good).toHaveAttribute('loading', 'lazy');
  await expect.poll(() => good.evaluate((el) => (el as HTMLImageElement).naturalWidth)).toBeGreaterThan(0);
  // The broken image is replaced by a box showing its alt text.
  await expect(page.getByRole('img', { name: 'A missing photo' })).toHaveCount(0);
  await expect(page.getByText('A missing photo')).toBeVisible();
  const overflow = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
  expect(overflow).toBeLessThanOrEqual(0);
});

test('a gallery can be added and edited in the builder, then published and seen', async ({ owner }) => {
  const { page, api, publicKey } = owner;
  await serveGalleryImages(page);
  await openBuilder(page, 0);
  await page.getByRole('button', { name: 'Add Image Gallery' }).click();
  await openSettings(page, 'gallery');
  await page.getByLabel('Heading', { exact: true }).fill('Our work');
  await page.getByRole('button', { name: 'Add image', exact: true }).click();
  await page.getByLabel('Image address', { exact: true }).fill(GOOD_IMAGE);
  await page.getByLabel('Alt text', { exact: true }).fill('<b>Studio</b>');
  await expect
    .poll(async () => {
      const [g] = (await api.readDraft()).components;
      return g?.type === 'GALLERY' ? [g.props.heading, g.props.images.map((i) => [i.imageUrl, i.alt])] : null;
    })
    .toEqual(['Our work', [[GOOD_IMAGE, '<b>Studio</b>']]]);
  await page.getByRole('button', { name: 'Publish', exact: true }).click();
  await expect(page.getByText('Store published')).toBeVisible();
  await page.goto(await storefrontUrl(api));
  await expect(page.getByRole('heading', { name: 'Our work' })).toBeVisible();
  await expect(page.getByRole('img', { name: '<b>Studio</b>' })).toBeVisible();
});

test('an unsafe gallery address is refused by the server and the draft is unchanged', async ({ owner }) => {
  const { page, api } = owner;
  await serveGalleryImages(page);
  await api.saveDraft({ components: ordered([galleryBlock([{ id: 'a', imageUrl: GOOD_IMAGE, alt: 'Kept' }])]) });
  await openBuilder(page, 1);
  await openSettings(page, 'gallery');
  const field = page.getByLabel('Image address', { exact: true });
  await field.fill('javascript:alert(1)');
  await field.blur();
  await expect(page.getByRole('alert').filter({ hasText: 'Use an address that starts with https://' })).toBeVisible();
  await expect(page.getByText('gallery image address is unsafe')).toBeVisible();
  const refused = await api.saveLayoutRaw([galleryBlock([{ id: 'a', imageUrl: 'data:image/png;base64,AAAA', alt: 'x' }])]);
  expect(refused.status).toBe(400);
  expect(refused.error).toBe('layout: gallery image address is unsafe');
  const [stored] = (await api.readDraft()).components;
  expect(stored?.type === 'GALLERY' && stored.props.images.map((i) => i.imageUrl)).toEqual([GOOD_IMAGE]);
});

test("a footer's links navigate and Back to top scrolls to the top", async ({ owner }) => {
  const { page, api, publicKey } = owner;
  await api.saveDraft({
    pages: [ABOUT],
    components: ordered([
      ...Array.from({ length: 14 }, (_, i) => textBlock(`t${i}`, `Section ${i + 1}`)),
      {
        id: 'f',
        position: 0,
        type: 'FOOTER',
        props: {
          copyright: '(c) <i>Shop</i>',
          backToTop: true,
          columns: [
            {
              id: 'c1',
              heading: 'Company',
              links: [
                { id: 'l1', label: 'About us', target: { kind: 'page', pageId: 'about-id' } },
                { id: 'l2', label: 'Elsewhere', target: { kind: 'url', href: 'https://elsewhere.example.com' } },
              ],
            },
          ],
        },
      },
    ]),
  });
  await api.publish();
  await page.goto(await storefrontUrl(api));
  await expect(page.getByRole('heading', { name: 'Section 1', exact: true })).toBeVisible();
  await expect(page.getByText('(c) <i>Shop</i>')).toBeAttached();
  const outside = page.getByRole('link', { name: 'Elsewhere' });
  await expect(outside).toHaveAttribute('rel', 'noopener noreferrer');
  await expect(outside).toHaveAttribute('target', '_blank');

  // Back to top: a button, operable by keyboard, that returns to the top of the page.
  const top = page.getByRole('button', { name: 'Back to top' });
  await top.scrollIntoViewIfNeeded();
  expect(await page.evaluate(() => window.scrollY)).toBeGreaterThan(200);
  await top.focus();
  await page.keyboard.press('Enter');
  await expect.poll(() => page.evaluate(() => window.scrollY)).toBe(0);
  await top.scrollIntoViewIfNeeded();
  await top.click();
  await expect.poll(() => page.evaluate(() => window.scrollY)).toBe(0);

  // The small storefront line stays beneath the footer block.
  await expect(page.getByText('Powered by SoroCart')).toBeAttached();

  await page.getByRole('link', { name: 'About us' }).click();
  await expect(page).toHaveURL(`${await storefrontUrl(api)}/about-us`);
});

test('a footer can be added, edited with a nested links list, published and seen', async ({ owner }) => {
  const { page, api, publicKey } = owner;
  await api.saveDraft({ pages: [ABOUT] });
  await openBuilder(page, 0);
  await page.getByRole('button', { name: 'Add Footer' }).click();
  await openSettings(page, 'footer');
  await page.getByLabel('Copyright', { exact: true }).fill('(c) My shop');
  await page.getByRole('button', { name: 'Add link to column 1' }).click();
  const col1 = page.getByRole('group', { name: 'column 1', exact: true });
  await col1.getByLabel('Link label', { exact: true }).last().fill('About');
  await col1.getByRole('combobox', { name: 'Link' }).last().click();
  await page.getByRole('option', { name: 'About us' }).click();
  await expect
    .poll(async () => {
      const [f] = (await api.readDraft()).components;
      return f?.type === 'FOOTER' ? [f.props.copyright, f.props.columns[0]?.links.map((l) => [l.label, l.target])] : null;
    })
    .toEqual(['(c) My shop', [['Home', { kind: 'page', pageId: 'home' }], ['About', { kind: 'page', pageId: 'about-id' }]]]);
  await page.getByRole('button', { name: 'Publish', exact: true }).click();
  await expect(page.getByText('Store published')).toBeVisible();

  await page.goto(await storefrontUrl(api));
  await expect(page.getByText('(c) My shop')).toBeVisible();
  await expect(page.getByRole('heading', { name: 'Shop', exact: true })).toBeVisible();
  await expect(page.getByRole('heading', { name: 'Help', exact: true })).toBeVisible();
  await expect(page.getByRole('link', { name: 'Home', exact: true })).toHaveAttribute('href', await storefrontUrl(api));
  await expect(page.getByRole('link', { name: 'About', exact: true })).toHaveAttribute('href', `${await storefrontUrl(api)}/about-us`);
  const copyright = await page.getByText('(c) My shop').boundingBox();
  const powered = await page.getByText('Powered by SoroCart').boundingBox();
  expect(copyright && powered && powered.y > copyright.y).toBe(true);
});
