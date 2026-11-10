import type { Page } from '@playwright/test';
import { expect, test } from './fixtures';
import { openBuilder } from './helpers/blocks';
import { storePage } from './helpers/builder';

const ABOUT = storePage('about-id', 'About us', 'about-us');

/** Opens a block's settings; a block just added from the palette may already have them open. */
async function openSettings(page: Page, name: string): Promise<void> {
  const edit = page.getByRole('button', { name: `Edit ${name} block` });
  if ((await edit.getAttribute('aria-expanded')) !== 'true') await edit.click();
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

  await page.goto(`/store/${publicKey}`);
  const link = page.getByRole('link', { name: 'Read about us' });
  await expect(link).toBeVisible();
  await expect(link).toHaveAttribute('href', `/store/${publicKey}/about-us`);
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

  await page.goto(`/store/${publicKey}`);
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
  await page.goto(`/store/${publicKey}`);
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
  await page.goto(`/store/${publicKey}`);
  await expect(page.locator('details summary')).toHaveText(['Question 2?', 'Question 1?', 'Question 3?']);
});
