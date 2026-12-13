import type { Locator, Page } from '@playwright/test';
import { expect, test } from './fixtures';
import { dragWithMouse } from './helpers/layout';
import { hero, isDesktop, openBuilder, ordered } from './helpers/blocks';
import {
  HOME_PAGE_ID,
  inMiddleBand,
  closeStoreSettings,
  isShifted,
  navLabels,
  navRows,
  navbar,
  navigationPanel,
  openStoreSettings,
  pageRows,
  pageTitles,
  pageLink,
  pagesPanel,
  scrollToCentre,
  storeNav,
  storePage,
} from './helpers/builder';
import type { StoreApi } from './helpers/store';
import { storefrontUrl } from './helpers/store';

const MOBILE_DRAG =
  'Pointer drags of the sidebar grips are a desktop interaction: the mobile project emulates touch, not a mouse. The keyboard reorder tests below cover reordering on the mobile project.';

const PAGES = [storePage('p-alpha', 'Alpha page', 'alpha'), storePage('p-beta', 'Beta page', 'beta'), storePage('p-gamma', 'Gamma page', 'gamma')];
const LINKS = [pageLink('l-alpha', 'Alpha link', 'p-alpha'), pageLink('l-beta', 'Beta link', 'p-beta'), pageLink('l-gamma', 'Gamma link', 'p-gamma')];

/** A Home hero, three extra pages and a navbar with one link to each page. */
async function seedPagesAndLinks(api: StoreApi): Promise<void> {
  await api.saveDraft({ components: ordered([hero('h', 'Home hero')]), pages: PAGES, navigation: navbar(LINKS) });
}

const draftPageTitles = async (api: StoreApi) => (await api.readDraft()).pages.map((p) => p.title);
const draftLinkLabels = async (api: StoreApi) => (await api.readDraft()).navigation?.links.map((l) => l.label) ?? [];

/** Publishes the draft and returns the live store's navigation link texts, in order. */
async function publishedNavLinks(page: Page, api: StoreApi, publicKey: string): Promise<Locator> {
  await api.publish();
  await page.goto(await storefrontUrl(api));
  await expect(page.getByRole('heading', { name: 'Home hero' })).toBeVisible();
  // The owner's links are list items; the shopper's Cart and account controls share the bar but are not.
  return storeNav(page).getByRole('listitem').getByRole('link');
}

/** Pointer drag of a sidebar grip onto another row, releasing once the target has made way. */
async function dragGripOnto(page: Page, grip: Locator, target: Locator): Promise<void> {
  await scrollToCentre(target);
  expect(await inMiddleBand(page, grip)).toBe(true);
  expect(await inMiddleBand(page, target)).toBe(true);
  await dragWithMouse(page, grip, target, {
    steps: 20,
    beforeRelease: () => expect.poll(() => isShifted(target)).toBe(true),
  });
}

test('an added page and nav link show in the builder and on the published store', async ({ owner }) => {
  const { page, api, publicKey } = owner;
  await api.saveDraft({ components: ordered([hero('h', 'Home hero')]) });
  await openBuilder(page, 1);

  await openStoreSettings(page, 'Pages');
  const pages = pagesPanel(page);
  await pages.getByLabel('New page title', { exact: true }).fill('About us');
  await pages.getByRole('button', { name: 'Add page' }).click();
  // The new page is selected for editing.
  await expect(pages.getByRole('button', { name: 'About us', exact: true })).toHaveAttribute('aria-pressed', 'true');
  await closeStoreSettings(page);
  await expect(page.getByRole('heading', { name: 'Editing: About us' })).toBeVisible();

  const settings = await openStoreSettings(page, 'Identity');
  const name = settings.getByLabel('Store name', { exact: true });
  await name.fill('Test brand');
  await settings.getByRole('button', { name: 'Forest', exact: true }).click();
  await expect(name).toHaveValue('Test brand');
  await openStoreSettings(page, 'Navigation');
  const nav = navigationPanel(page);
  // The radio input is visually hidden; people click its visible label.
  await nav.getByText('Navbar', { exact: true }).click();
  await expect(nav.getByRole('radio', { name: 'Navbar' })).toBeChecked();
  await expect(nav.getByLabel('Store name', { exact: true })).toHaveCount(0);
  await nav.getByRole('button', { name: 'Add link' }).click();
  await nav.getByLabel('Label for link 1', { exact: true }).fill('About link');
  await nav.getByLabel('Link', { exact: true }).click();
  await page.getByRole('option', { name: 'About us', exact: true }).click();
  await expect(nav.getByLabel('Link', { exact: true })).toHaveText('About us');
  await expect.poll(() => navLabels(page)).toEqual(['About link']);

  await expect
    .poll(async () => {
      const d = await api.readDraft();
      const about = d.pages[0];
      return {
        name: d.theme.brandName,
        pages: d.pages.map((p) => [p.title, p.slug]),
        links: d.navigation?.links.map((l) => [l.label, l.target.kind === 'page' && l.target.pageId === about?.id]),
      };
    })
    .toEqual({ name: 'Test brand', pages: [['About us', 'about-us']], links: [['About link', true]] });

  const links = await publishedNavLinks(page, api, publicKey);
  await expect(storeNav(page)).toContainText('Test brand');
  await expect(links).toHaveText(['About link']);
  await expect(links.first()).toHaveAttribute('href', `${await storefrontUrl(api)}/about-us`);
  await links.first().click();
  await expect(page).toHaveURL(`${await storefrontUrl(api)}/about-us`);
  await expect(page.getByText("This page doesn't have any content yet.")).toBeVisible();
  await expect(storeNav(page).getByRole('link', { name: 'About link' })).toHaveAttribute('aria-current', 'page');
});

test('dragging a nav link grip reorders the links in the builder and on the published store', async ({ owner }, info) => {
  test.skip(!isDesktop(info), MOBILE_DRAG);
  const { page, api, publicKey } = owner;
  await seedPagesAndLinks(api);
  await openBuilder(page, 1);
  await openStoreSettings(page, 'Navigation');
  await expect.poll(() => navLabels(page)).toEqual(['Alpha link', 'Beta link', 'Gamma link']);

  const grip = navigationPanel(page).getByRole('button', { name: 'Drag to reorder Beta link' });
  await dragGripOnto(page, grip, navRows(page).nth(0));

  const expected = ['Beta link', 'Alpha link', 'Gamma link'];
  await expect.poll(() => navLabels(page)).toEqual(expected);
  await expect.poll(() => draftLinkLabels(api)).toEqual(expected);
  await expect(await publishedNavLinks(page, api, publicKey)).toHaveText(expected);
});

test('dragging a page row grip reorders the pages in the builder and on the published store', async ({ owner }, info) => {
  test.skip(!isDesktop(info), MOBILE_DRAG);
  const { page, api, publicKey } = owner;
  await seedPagesAndLinks(api);
  await openBuilder(page, 1);
  await openStoreSettings(page, 'Pages');
  await expect(pageTitles(page)).toHaveText(['Alpha page', 'Beta page', 'Gamma page']);

  const grip = pagesPanel(page).getByRole('button', { name: 'Drag to reorder Gamma page' });
  await dragGripOnto(page, grip, pageRows(page).nth(0));

  const expected = ['Gamma page', 'Alpha page', 'Beta page'];
  await expect(pageTitles(page)).toHaveText(expected);
  await expect.poll(() => draftPageTitles(api)).toEqual(expected);
  // The storefront shows pages only through links, so the published order is read from the snapshot;
  // the nav links (which follow their own order) are unchanged.
  const links = await publishedNavLinks(page, api, publicKey);
  expect((await api.readPublic()).pages.map((p) => p.title)).toEqual(expected);
  await expect(links).toHaveText(['Alpha link', 'Beta link', 'Gamma link']);
});

test('the keyboard reorders nav links and pages (Space, arrow, Space)', async ({ owner }) => {
  const { page, api, publicKey } = owner;
  await seedPagesAndLinks(api);
  await openBuilder(page, 1);
  await openStoreSettings(page, 'Navigation');

  const linkGrip = navigationPanel(page).getByRole('button', { name: 'Drag to reorder Alpha link' });
  await linkGrip.focus();
  await page.keyboard.press('Space');
  await page.keyboard.press('ArrowDown');
  await page.keyboard.press('Space');
  await expect(linkGrip).toBeFocused();
  const links = ['Beta link', 'Alpha link', 'Gamma link'];
  await expect.poll(() => navLabels(page)).toEqual(links);
  await expect.poll(() => draftLinkLabels(api)).toEqual(links);

  await openStoreSettings(page, 'Pages');
  const pageGrip = pagesPanel(page).getByRole('button', { name: 'Drag to reorder Gamma page' });
  await pageGrip.focus();
  await page.keyboard.press('Space');
  await page.keyboard.press('ArrowUp');
  await page.keyboard.press('ArrowUp');
  await page.keyboard.press('Space');
  await expect(pageGrip).toBeFocused();
  const pages = ['Gamma page', 'Alpha page', 'Beta page'];
  await expect(pageTitles(page)).toHaveText(pages);
  await expect.poll(() => draftPageTitles(api)).toEqual(pages);

  await expect(await publishedNavLinks(page, api, publicKey)).toHaveText(links);
  expect((await api.readPublic()).pages.map((p) => p.title)).toEqual(pages);
});

test('page rows keep Home first and let owners move and rename a page in place', async ({ owner }) => {
  const { page, api } = owner;
  await seedPagesAndLinks(api);
  await openBuilder(page, 1);
  await openStoreSettings(page, 'Pages');
  await expect(pagesPanel(page).getByText('Fixed first')).toBeVisible();
  await expect(pageRows(page).nth(1)).toContainText('/beta');
  await pageRows(page).nth(1).getByRole('button', { name: 'Move up Beta page' }).click();
  await expect(pageTitles(page)).toHaveText(['Beta page', 'Alpha page', 'Gamma page']);
  const row = pageRows(page).first();
  await row.getByRole('button', { name: 'Beta page', exact: true }).click();
  await row.getByLabel('Page title').fill('New Beta page');
  await expect(row).toContainText('/beta');
  await expect.poll(() => draftPageTitles(api)).toEqual(['New Beta page', 'Alpha page', 'Gamma page']);
});

test('deleting a page asks first: Cancel and Escape keep it, Confirm removes it and its nav links', async ({ owner }) => {
  const { page, api, publicKey } = owner;
  await api.saveDraft({
    components: ordered([hero('h', 'Home hero')]),
    pages: [storePage('p-about', 'About', 'about'), storePage('p-faq', 'FAQ', 'faq')],
    navigation: navbar([pageLink('l-home', 'Home link', HOME_PAGE_ID), pageLink('l-about', 'About link', 'p-about'), pageLink('l-about-2', 'Our story', 'p-about'), pageLink('l-faq', 'FAQ link', 'p-faq')]),
  });
  await openBuilder(page, 1);
  await openStoreSettings(page, 'Pages');
  const pages = pagesPanel(page);
  await pages.getByRole('button', { name: 'About', exact: true }).click();
  await expect(pages.getByRole('button', { name: 'About', exact: true })).toHaveAttribute('aria-pressed', 'true');

  const trigger = pages.getByRole('button', { name: 'Delete page' });
  const dialog = page.getByRole('alertdialog', { name: 'Delete "About"?' });

  // Cancel: nothing changes and focus returns to the trigger.
  await trigger.click();
  await expect(dialog).toBeVisible();
  await expect(dialog).toContainText('Its blocks and any links to it are removed.');
  await dialog.getByRole('button', { name: 'Cancel' }).click();
  await expect(dialog).toBeHidden();
  await expect(trigger).toBeFocused();
  await expect(pageTitles(page)).toHaveText(['About', 'FAQ']);

  // Escape cancels the same way.
  await trigger.click();
  await expect(dialog).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(dialog).toBeHidden();
  await expect(trigger).toBeFocused();
  await expect(pageTitles(page)).toHaveText(['About', 'FAQ']);
  expect((await api.readDraft()).pages.map((p) => p.title)).toEqual(['About', 'FAQ']);

  // Confirm: the page and both links to it go; the builder goes back to Home.
  await trigger.click();
  await dialog.getByRole('button', { name: 'Confirm delete' }).click();
  await expect(dialog).toBeHidden();
  await expect(pageTitles(page)).toHaveText(['FAQ']);
  await expect(pages.getByRole('button', { name: 'Home', exact: true })).toHaveAttribute('aria-pressed', 'true');
  await openStoreSettings(page, 'Navigation');
  await expect.poll(() => navLabels(page)).toEqual(['Home link', 'FAQ link']);
  await expect
    .poll(async () => {
      const d = await api.readDraft();
      return { pages: d.pages.map((p) => p.title), links: d.navigation?.links.map((l) => l.label) };
    })
    .toEqual({ pages: ['FAQ'], links: ['Home link', 'FAQ link'] });

  await expect(await publishedNavLinks(page, api, publicKey)).toHaveText(['Home link', 'FAQ link']);
  await page.goto(`${await storefrontUrl(api)}/about`);
  await expect(page.getByText("We couldn't find that page.")).toBeVisible();
});
