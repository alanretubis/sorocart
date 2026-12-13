import { openBuilderStoreMenu } from './helpers/builder';
import { openOrderDetails } from './helpers/owner-orders';
import AxeBuilder from '@axe-core/playwright';
import type { Page } from '@playwright/test';
import { expect, requireBaseUrl, test, withOwner } from './fixtures';
import { ageOrderStatusChange, lapseIssueProposal, storedIssueStatus } from './helpers/db';
import { formatViolations, WCAG_TAGS } from './helpers/axe';
import { openBuilder, ordered } from './helpers/blocks';
import { noHorizontalOverflow, setColorScheme } from './helpers/layout';
import { placeShopperOrderKeepingSession, productGrid, publishShop, shopperGroup } from './helpers/shopper';
import type { StoreApi } from './helpers/store';
import { storefrontUrl, storeHandle } from './helpers/store';

const MUG = { name: 'Mug', priceAmount: 2.5, inventory: 20 };
const WINDOW_CLOSED = 'Problems with this order can no longer be raised here.';

// ---- Shopper side ----

const orderPage = (handle: string, number: number) => `/s/${handle}/order/${number}`;
/** The issue panel on the order page; its name is its heading ("Problem with this order?" or "Problem: …"). */
const panel = (page: Page) => page.getByRole('region', { name: /^Problem/ });
const panelHeading = (page: Page) => panel(page).getByRole('heading', { level: 2 });
const proposal = (page: Page, outcome: string) => page.getByRole('region', { name: `The store marked this resolved: ${outcome}` });

const origin = (page: Page) => ({ Origin: new URL(page.url()).origin });

/** Opens an issue by request, as the signed-in shopper on `page` (the test is not about that step). */
async function openIssueByRequest(page: Page, publicKey: string, number: number, body = "It hasn't come yet.", reason = 'NOT_ARRIVED') {
  const res = await page.request.post(`/api/shopper/orders/${number}/issue`, { headers: origin(page), data: { store: publicKey, reason, body } });
  expect(res.status(), await res.text()).toBe(201);
}

async function shopperMessageByRequest(page: Page, publicKey: string, number: number, body: string) {
  const res = await page.request.post(`/api/shopper/orders/${number}/issue/messages`, { headers: origin(page), data: { store: publicKey, body } });
  expect(res.status(), await res.text()).toBe(200);
}

async function proposeByRequest(api: StoreApi, number: number, outcome = 'REFUNDED', body = 'Refunded in full.') {
  const res = await api.request.post(`/api/store/orders/${number}/issue/propose`, { data: { outcome, body } });
  expect(res.status(), await res.text()).toBe(200);
}

/** The header's My orders link carries "(new reply)"; below lg it lives in the account panel. */
async function expectMyOrdersNewReply(page: Page): Promise<void> {
  const group = shopperGroup(page);
  if ((page.viewportSize()?.width ?? 0) < 1024) await group.getByRole('button', { name: /^Account: / }).click();
  await expect(group.getByRole('link', { name: 'My orders (new reply)' })).toBeVisible();
  if ((page.viewportSize()?.width ?? 0) < 1024) await page.keyboard.press('Escape');
}

// ---- Owner side ----

const card = (page: Page, number: number) => page.getByRole('article', { name: `Order #${number}` });
const ownerIssue = (page: Page, number: number) => card(page, number).getByRole('region', { name: 'Issue' });

test('the full loop: a shopper reports a problem, the owner replies and marks it resolved, the shopper confirms', async ({ owner, browser, baseURL }, testInfo) => {
  test.setTimeout(120_000);
  const { page, api, publicKey } = owner;
  // A store with a header: the shopper's controls (and the new-reply dot on My orders) live in its top bar.
  const mug = await api.addProduct(MUG);
  await api.saveDraft({ components: ordered([productGrid()]), navigation: { style: 'header', brand: 'Issue shop', links: [] } });
  await api.publish();
  const placed = await placeShopperOrderKeepingSession(browser, baseURL!, testInfo.project.use, await storeHandle(api), mug.id, 1);
  try {
    const shopper = placed.page;
    await shopper.goto(orderPage(await storeHandle(owner.api), placed.number));
    await expect(panelHeading(shopper)).toHaveText('Problem with this order?');
    await shopper.getByRole('button', { name: 'Report a problem' }).click();
    await shopper.getByRole('combobox', { name: 'What went wrong?' }).click();
    await shopper.getByRole('option', { name: "Didn't arrive" }).click();
    await panel(shopper).getByLabel('Message').fill("It's been a week and nothing came.");
    await panel(shopper).getByRole('button', { name: 'Send' }).click();
    await expect(panelHeading(shopper)).toHaveText("Problem: Didn't arrive · Open");
    await expect(panel(shopper).getByRole('list', { name: 'Conversation' })).toContainText("It's been a week and nothing came.");

    // The owner: the toolbar count leads to the Issues filter, where the card says there is something new.
    await openBuilder(page, 1);
    await openBuilderStoreMenu(page);
    await page.getByRole('link', { name: 'Issues (1)' }).click();
    await expect(page).toHaveURL(/\/orders\?filter=issues$/);
    await expect(page.getByRole('button', { name: 'Issues (1)' })).toHaveAttribute('aria-pressed', 'true');
    await openOrderDetails(page, placed.number);
    const issue = ownerIssue(page, placed.number);
    await expect(issue).toContainText("Didn't arrive · Open");
    await expect(issue.getByText('New message')).toBeVisible();
    await issue.getByRole('button', { name: 'Show conversation' }).click();
    const conversation = issue.getByRole('list', { name: 'Conversation' });
    await expect(conversation).toContainText('Order Shopper');
    await expect(conversation).toContainText("It's been a week and nothing came.");
    await expect(issue.getByText('New message')).toHaveCount(0);
    await issue.getByLabel('Message').fill('Sorry! The courier has it. Sending another.');
    await issue.getByRole('button', { name: 'Reply' }).click();
    await expect(conversation).toContainText('Sorry! The courier has it. Sending another.');
    await issue.getByRole('button', { name: 'Mark resolved' }).click();
    await issue.getByRole('combobox', { name: 'Outcome' }).click();
    await page.getByRole('option', { name: 'Replaced or re-sent' }).click();
    await issue.getByLabel('Message').fill('A new one went out today.');
    await issue.getByRole('button', { name: 'Mark resolved', exact: true }).click();
    await expect(issue.getByText('Waiting for the shopper to confirm.')).toBeVisible();
    await expect(issue).toContainText("Didn't arrive · Marked resolved");
    await expect(conversation).toContainText('You marked this resolved: Replaced or re-sent');

    // The shopper: My orders and the header say there is an answer to give.
    await shopper.goto(`${await storefrontUrl(api)}/orders`);
    const row = shopper.getByRole('list', { name: 'Your orders' }).getByRole('listitem').filter({ hasText: `Order #${placed.number}` });
    await expect(row.getByText('Issue · awaiting your answer')).toBeVisible();
    await expectMyOrdersNewReply(shopper);
    await shopper.goto(orderPage(await storeHandle(owner.api), placed.number));
    await expect(panel(shopper).getByText('New reply from the store')).toBeVisible();
    await expect(panelHeading(shopper)).toHaveText("Problem: Didn't arrive · Marked resolved");
    const thread = panel(shopper).getByRole('list', { name: 'Conversation' });
    await expect(thread).toContainText('Store');
    await expect(thread).toContainText('Sorry! The courier has it. Sending another.');
    await expect(thread).toContainText('A new one went out today.');
    await proposal(shopper, 'Replaced or re-sent').getByRole('button', { name: 'That fixed it' }).click();
    await expect(panelHeading(shopper)).toHaveText("Problem: Didn't arrive · Resolved");
    await expect(thread).toContainText('You said this fixed it');
    await expect(shopper.getByRole('button', { name: 'That fixed it' })).toHaveCount(0);

    // Both sides show it resolved; it has left the owner's Issues filter and toolbar.
    await page.goto('/orders');
    await openOrderDetails(page, placed.number);
    await expect(ownerIssue(page, placed.number)).toContainText("Didn't arrive · Resolved");
    await expect(ownerIssue(page, placed.number).getByText('New message')).toBeVisible();
    await ownerIssue(page, placed.number).getByRole('button', { name: 'Show conversation' }).click();
    await expect(ownerIssue(page, placed.number).getByRole('list', { name: 'Conversation' })).toContainText('The shopper said this fixed it');
    await expect(page.getByRole('button', { name: 'Issues (0)' })).toBeVisible();
    await openBuilder(page, 1);
    await openBuilderStoreMenu(page);
    await expect(page.getByRole('link', { name: 'Orders (1)' })).toBeVisible();
    await expect(page.getByRole('link', { name: /^Issues/ })).toHaveCount(0);
  } finally { await placed.close(); }
});

test('a message while marked resolved keeps the proposal, Not fixed reopens it, and Withdraw closes it', async ({ owner, browser, baseURL }, testInfo) => {
  test.setTimeout(120_000);
  const { page, api, publicKey } = owner;
  const [mug] = await publishShop(api, [MUG]);
  const placed = await placeShopperOrderKeepingSession(browser, baseURL!, testInfo.project.use, await storeHandle(api), mug.id, 1);
  try {
    const shopper = placed.page;
    const n = placed.number;
    await shopper.goto(orderPage(await storeHandle(owner.api), n));
    await openIssueByRequest(shopper, publicKey, n);
    await proposeByRequest(api, n, 'REFUNDED', 'Refunded in full.');
    // The owner reads it, so anything new afterwards comes from the shopper.
    await page.goto('/orders');
    await openOrderDetails(page, n);
    await ownerIssue(page, n).getByRole('button', { name: 'Show conversation' }).click();
    await expect(ownerIssue(page, n).getByText('Waiting for the shopper to confirm.')).toBeVisible();

    // "Thanks" while proposed: still proposed, the owner is told, the choice shows again (Review Focus 3).
    await shopper.reload();
    await expect(panelHeading(shopper)).toHaveText("Problem: Didn't arrive · Marked resolved");
    await panel(shopper).getByLabel('Message').fill('Thanks, checking my account.');
    await panel(shopper).getByRole('button', { name: 'Send' }).click();
    await expect(panel(shopper).getByRole('list', { name: 'Conversation' })).toContainText('Thanks, checking my account.');
    await expect(panelHeading(shopper)).toHaveText("Problem: Didn't arrive · Marked resolved");
    await expect(proposal(shopper, 'Refund reported by store').getByRole('button', { name: 'That fixed it' })).toBeVisible();
    await expect(proposal(shopper, 'Refund reported by store').getByRole('button', { name: 'Not fixed' })).toBeVisible();
    await page.reload();
    await openOrderDetails(page, n);
    await expect(ownerIssue(page, n)).toContainText("Didn't arrive · Marked resolved");
    await expect(ownerIssue(page, n).getByText('New message')).toBeVisible();
    await ownerIssue(page, n).getByRole('button', { name: 'Show conversation' }).click();
    await expect(ownerIssue(page, n).getByText('New message')).toHaveCount(0);

    // Not fixed: open again, and the owner sees it as new.
    await proposal(shopper, 'Refund reported by store').getByRole('button', { name: 'Not fixed' }).click();
    await expect(panelHeading(shopper)).toHaveText("Problem: Didn't arrive · Open");
    await expect(panel(shopper).getByRole('list', { name: 'Conversation' })).toContainText('Reopened: not fixed');
    await expect(shopper.getByRole('button', { name: 'That fixed it' })).toHaveCount(0);
    await page.reload();
    await openOrderDetails(page, n);
    await expect(ownerIssue(page, n)).toContainText("Didn't arrive · Open");
    await expect(ownerIssue(page, n).getByText('New message')).toBeVisible();
    await ownerIssue(page, n).getByRole('button', { name: 'Show conversation' }).click();
    await expect(ownerIssue(page, n).getByRole('list', { name: 'Conversation' })).toContainText('The shopper reopened this: not fixed');

    // Withdraw asks first; Keep issue changes nothing.
    await panel(shopper).getByRole('button', { name: 'Withdraw issue' }).click();
    const dialog = shopper.getByRole('alertdialog', { name: 'Withdraw this issue?' });
    await dialog.getByRole('button', { name: 'Keep issue' }).click();
    await expect(dialog).toBeHidden();
    await expect(panelHeading(shopper)).toHaveText("Problem: Didn't arrive · Open");
    await panel(shopper).getByRole('button', { name: 'Withdraw issue' }).click();
    await dialog.getByRole('button', { name: 'Withdraw issue' }).click();
    await expect(panelHeading(shopper)).toHaveText("Problem: Didn't arrive · Withdrawn");
    await expect(panel(shopper).getByRole('list', { name: 'Conversation' })).toContainText('You withdrew this issue');
    await expect(panel(shopper).getByLabel('Message')).toHaveCount(0);
    await expect(panel(shopper).getByRole('button', { name: 'Report a problem' })).toBeVisible();
    await page.reload();
    await openOrderDetails(page, n);
    await expect(ownerIssue(page, n)).toContainText("Didn't arrive · Withdrawn");
    await ownerIssue(page, n).getByRole('button', { name: 'Show conversation' }).click();
    await expect(ownerIssue(page, n).getByRole('list', { name: 'Conversation' })).toContainText('The shopper withdrew this issue');

    // A new issue on the same order keeps the withdrawn one as history on both sides.
    await openIssueByRequest(shopper, publicKey, n, 'The handle is cracked.', 'WRONG_OR_DAMAGED');
    await shopper.reload();
    await expect(panelHeading(shopper)).toHaveText('Problem: Wrong or damaged item · Open');
    await expect(panel(shopper).getByText("Earlier problem: Didn't arrive · Withdrawn")).toBeVisible();
    await page.reload();
    await openOrderDetails(page, n);
    await ownerIssue(page, n).getByRole('button', { name: 'Show conversation' }).click();
    await expect(ownerIssue(page, n).getByText("Earlier issue: Didn't arrive · Withdrawn")).toBeVisible();
  } finally { await placed.close(); }
});

test('a proposal left unanswered for 7 days closes as unconfirmed when the shopper next looks', async ({ owner, browser, baseURL }, testInfo) => {
  const { api, publicKey } = owner;
  const [mug] = await publishShop(api, [MUG]);
  const placed = await placeShopperOrderKeepingSession(browser, baseURL!, testInfo.project.use, await storeHandle(api), mug.id, 1);
  try {
    const shopper = placed.page;
    await shopper.goto(await storefrontUrl(api));
    await openIssueByRequest(shopper, publicKey, placed.number);
    await proposeByRequest(api, placed.number, 'EXPLAINED', 'It was delivered to your neighbour.');
    await lapseIssueProposal(publicKey, placed.number);
    // The 30-second checks only compute the close: the header alert and the owner's count drop it, nothing is saved.
    const polled = await shopper.request.get(`/api/shopper/orders/${placed.number}/issue?store=${publicKey}&poll=1`);
    expect((await polled.json()).issues[0]).toMatchObject({ status: 'CLOSED', closeReason: 'UNCONFIRMED' });
    expect(await (await shopper.request.get(`/api/shopper/issues?store=${publicKey}`)).json()).toEqual({ alert: false });
    expect(await (await api.request.get('/api/store/issues')).json()).toEqual({ unread: 0, open: 0 });
    expect(await storedIssueStatus(publicKey, placed.number)).toEqual({ status: 'PROPOSED', closeReason: null });

    await shopper.goto(orderPage(await storeHandle(owner.api), placed.number));
    await expect(panelHeading(shopper)).toHaveText("Problem: Didn't arrive · Closed, unconfirmed");
    await expect(panel(shopper).getByRole('list', { name: 'Conversation' })).toContainText('Closed automatically after 7 days');
    await expect(shopper.getByRole('button', { name: 'That fixed it' })).toHaveCount(0);
    // The shopper's view saved it.
    await expect.poll(() => storedIssueStatus(publicKey, placed.number)).toEqual({ status: 'CLOSED', closeReason: 'UNCONFIRMED' });
  } finally { await placed.close(); }
});

test('issues can be raised until 15 days after fulfilment, and not after', async ({ owner, browser, baseURL }, testInfo) => {
  const { api, publicKey } = owner;
  const [mug] = await publishShop(api, [MUG]);
  const placed = await placeShopperOrderKeepingSession(browser, baseURL!, testInfo.project.use, await storeHandle(api), mug.id, 1);
  try {
    const shopper = placed.page;
    await ageOrderStatusChange(publicKey, placed.number, 16);
    await shopper.goto(orderPage(await storeHandle(owner.api), placed.number));
    await expect(panel(shopper).getByText(WINDOW_CLOSED)).toBeVisible();
    await expect(shopper.getByRole('button', { name: 'Report a problem' })).toHaveCount(0);
    const refused = await shopper.request.post(`/api/shopper/orders/${placed.number}/issue`, { headers: origin(shopper), data: { store: publicKey, reason: 'NOT_ARRIVED', body: 'Late.' } });
    expect(refused.status()).toBe(409);
    expect(await refused.json()).toEqual({ error: WINDOW_CLOSED });

    await ageOrderStatusChange(publicKey, placed.number, 14);
    await shopper.reload();
    await expect(shopper.getByRole('button', { name: 'Report a problem' })).toBeVisible();
    await expect(panel(shopper).getByText(WINDOW_CLOSED)).toHaveCount(0);
  } finally { await placed.close(); }
});

test('another shopper and another owner see nothing, and two opens at once give one issue and one 409', async ({ owner, browser, baseURL, playwright }, testInfo) => {
  test.skip(testInfo.project.name === 'mobile', 'Request-level privacy and race checks; the device shape adds nothing.');
  const { api, publicKey } = owner;
  const [mug] = await publishShop(api, [MUG]);
  const mine = await placeShopperOrderKeepingSession(browser, baseURL!, testInfo.project.use, await storeHandle(api), mug.id, 1);
  const other = await placeShopperOrderKeepingSession(browser, baseURL!, testInfo.project.use, await storeHandle(api), mug.id, 1);
  try {
    const secret = 'My flat is 4B, the code is 1234.';
    await openIssueByRequest(mine.page, publicKey, mine.number, secret);
    const n = mine.number;
    const headers = origin(other.page);
    const asOther = [
      await other.page.request.get(`/api/shopper/orders/${n}/issue?store=${publicKey}`),
      await other.page.request.post(`/api/shopper/orders/${n}/issue`, { headers, data: { store: publicKey, reason: 'OTHER', body: 'Mine now?' } }),
      await other.page.request.post(`/api/shopper/orders/${n}/issue/messages`, { headers, data: { store: publicKey, body: 'Hello?' } }),
      await other.page.request.post(`/api/shopper/orders/${n}/issue/answer`, { headers, data: { store: publicKey, answer: 'withdraw' } }),
    ];
    expect(asOther.map((r) => r.status())).toEqual([404, 404, 404, 404]);
    for (const r of asOther) expect(await r.text()).not.toContain('4B');
    await other.page.goto(orderPage(await storeHandle(owner.api), n));
    await expect(other.page.getByText(secret)).toHaveCount(0);
    expect(await (await other.page.request.get(`/api/shopper/issues?store=${publicKey}`)).json()).toEqual({ alert: false });

    await withOwner({ playwright, baseURL: requireBaseUrl(baseURL) }, async (stranger) => {
      const asStranger = [
        await stranger.api.request.get(`/api/store/orders/${n}/issue`),
        await stranger.api.request.post(`/api/store/orders/${n}/issue/messages`, { data: { body: 'Hi' } }),
        await stranger.api.request.post(`/api/store/orders/${n}/issue/propose`, { data: { outcome: 'REFUNDED', body: 'Done' } }),
      ];
      expect(asStranger.map((r) => r.status())).toEqual([404, 404, 404]);
      for (const r of asStranger) expect(await r.text()).not.toContain('4B');
      expect(await (await stranger.api.request.get('/api/store/issues')).json()).toEqual({ unread: 0, open: 0 });
    });
    // Nothing the others tried changed the issue.
    const thread = await (await api.request.get(`/api/store/orders/${n}/issue`)).json();
    expect(thread.issues).toHaveLength(1);
    expect(thread.issues[0].status).toBe('OPEN');
    expect(thread.issues[0].messages.map((m: { body: string }) => m.body)).toEqual([secret]);

    // Two tabs open an issue on the other shopper's order at the same moment (Review Focus 1).
    const body = { store: publicKey, reason: 'PAYMENT', body: 'Charged twice.' };
    const results = await Promise.all([0, 1].map(() => other.page.request.post(`/api/shopper/orders/${other.number}/issue`, { headers, data: body })));
    const answers = await Promise.all(results.map(async (r) => `${r.status()} ${await r.text()}`));
    expect(results.map((r) => r.status()).sort(), answers.join(' | ')).toEqual([201, 409]);
    expect(await results.find((r) => r.status() === 409)!.json()).toEqual({ error: 'This order already has an open issue.' });
    const raced = await (await api.request.get(`/api/store/orders/${other.number}/issue`)).json();
    expect(raced.issues).toHaveLength(1);
    expect(raced.issues[0].messages).toHaveLength(1);
  } finally { await Promise.all([mine.close(), other.close()]); }
});

test('markup and a 1,000-character word show as text and never overflow at phone width', async ({ owner, browser, baseURL }, testInfo) => {
  const { page, api, publicKey } = owner;
  const [mug] = await publishShop(api, [MUG]);
  const placed = await placeShopperOrderKeepingSession(browser, baseURL!, testInfo.project.use, await storeHandle(api), mug.id, 1);
  try {
    const shopper = placed.page;
    const word = 'W'.repeat(1000);
    await shopper.setViewportSize({ width: 375, height: 667 });
    await shopper.goto(orderPage(await storeHandle(owner.api), placed.number));
    await openIssueByRequest(shopper, publicKey, placed.number, '<b>x</b>');
    await shopperMessageByRequest(shopper, publicKey, placed.number, word);
    await shopper.reload();
    const thread = panel(shopper).getByRole('list', { name: 'Conversation' });
    await expect(thread.getByText('<b>x</b>', { exact: true })).toBeVisible();
    await expect(thread.getByText(word, { exact: true })).toBeVisible();
    await expect(panel(shopper).locator('b')).toHaveCount(0);
    expect(await noHorizontalOverflow(shopper), 'shopper overflow at 375px').toBe(true);

    await page.setViewportSize({ width: 375, height: 667 });
    await page.goto('/orders?filter=issues');
    await openOrderDetails(page, placed.number);
    await ownerIssue(page, placed.number).getByRole('button', { name: 'Show conversation' }).click();
    const ownerThread = ownerIssue(page, placed.number).getByRole('list', { name: 'Conversation' });
    await expect(ownerThread.getByText('<b>x</b>', { exact: true })).toBeVisible();
    await expect(ownerThread.getByText(word, { exact: true })).toBeVisible();
    await expect(ownerIssue(page, placed.number).locator('b')).toHaveCount(0);
    expect(await noHorizontalOverflow(page), 'owner overflow at 375px').toBe(true);
  } finally { await placed.close(); }
});

test('the order page with an open and a proposed issue, and the Issues list, have no axe violations in light and dark', async ({ owner, browser, baseURL }, testInfo) => {
  test.setTimeout(120_000);
  const { page, api, publicKey } = owner;
  const [mug] = await publishShop(api, [MUG]);
  const placed = await placeShopperOrderKeepingSession(browser, baseURL!, testInfo.project.use, await storeHandle(api), mug.id, 1);
  try {
    const shopper = placed.page;
    const scan = async (target: Page, include: string, state: string) => {
      for (const scheme of ['light', 'dark'] as const) {
        await setColorScheme(target, scheme);
        const results = await new AxeBuilder({ page: target }).include(include).withTags(WCAG_TAGS).analyze();
        expect(formatViolations(results.violations), `axe ${state} (${scheme})`).toEqual([]);
      }
      await setColorScheme(target, 'light');
      expect(await noHorizontalOverflow(target), `overflow ${state}`).toBe(true);
    };
    await shopper.goto(await storefrontUrl(api));
    await openIssueByRequest(shopper, publicKey, placed.number);
    // A store reply, so the "New reply from the store" marker is part of the scan.
    expect((await api.request.post(`/api/store/orders/${placed.number}/issue/messages`, { data: { body: 'Looking into it.' } })).status()).toBe(200);
    await shopper.goto(orderPage(await storeHandle(owner.api), placed.number));
    await expect(panelHeading(shopper)).toHaveText("Problem: Didn't arrive · Open");
    await expect(panel(shopper).getByText('New reply from the store')).toBeVisible();
    await scan(shopper, 'section', 'open issue');

    await proposeByRequest(api, placed.number, 'REPLACED', 'Sent another.');
    await shopper.reload();
    await expect(proposal(shopper, 'Replaced or re-sent')).toBeVisible();
    await scan(shopper, 'section', 'proposed issue');

    await shopperMessageByRequest(shopper, publicKey, placed.number, 'Thanks, waiting for it.');
    await page.goto('/orders?filter=issues');
    await openOrderDetails(page, placed.number);
    await expect(ownerIssue(page, placed.number).getByText('New message')).toBeVisible();
    await ownerIssue(page, placed.number).getByRole('button', { name: 'Show conversation' }).click();
    await expect(ownerIssue(page, placed.number).getByText('Waiting for the shopper to confirm.')).toBeVisible();
    await scan(page, 'main', 'owner issues list');
  } finally { await placed.close(); }
});

test('a store with a sidebar navigation still shows the new-reply dot on My orders', async ({ owner, browser, baseURL }, testInfo) => {
  test.setTimeout(120_000);
  const { api, publicKey } = owner;
  // With a sidebar the shopper's controls sit at the top of the page content, not in a header.
  const mug = await api.addProduct(MUG);
  await api.saveDraft({ components: ordered([productGrid()]), navigation: { style: 'sidebar', brand: 'Side shop', links: [] } });
  await api.publish();
  const placed = await placeShopperOrderKeepingSession(browser, baseURL!, testInfo.project.use, await storeHandle(api), mug.id, 1);
  try {
    const shopper = placed.page;
    await openIssueByRequest(shopper, publicKey, placed.number);
    const reply = await api.request.post(`/api/store/orders/${placed.number}/issue/messages`, { data: { body: 'Looking into it.' } });
    expect(reply.status(), await reply.text()).toBe(200);
    await shopper.goto(await storefrontUrl(api));
    await expect(shopperGroup(shopper).getByRole('link', { name: 'My orders (new reply)' })).toBeVisible();
  } finally { await placed.close(); }
});
