import { fireEvent, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { BlockSettings } from '@/components/builder/BlockSettings';
import { ComponentRenderer } from '@/components/builder/ComponentRenderer';
import { THEME_PRESETS } from '@/lib/themePresets';
import { contrastRatio, readableTextOn } from '@/lib/blockLayout';
import { createComponent } from '@/lib/storeContent';
import { PromoCard, StoreComponent, StorePage } from '@/types/store';

const theme = THEME_PRESETS[0].theme;

let uuid = 0;
beforeEach(() => {
  uuid = 0;
  Object.defineProperty(globalThis, 'crypto', { value: { randomUUID: () => `uuid-${++uuid}` }, configurable: true });
});

const ABOUT: StorePage = { id: 'about-id', title: 'About', slug: 'about', components: [] };

type Rail = Extract<StoreComponent, { type: 'PROMO_RAIL' }>;
const pc = (id: string, extra: Partial<PromoCard> = {}): PromoCard => ({
  id,
  heading: `Card ${id}`,
  subline: '',
  imageUrl: '',
  finePrint: '',
  background: null,
  link: null,
  ...extra,
});
const rail = (cards: PromoCard[], heading = ''): Rail => ({ id: 'pr1', position: 0, type: 'PROMO_RAIL', props: { heading, cards } });

const renderBlock = (component: StoreComponent, interactive = true) =>
  render(
    <ComponentRenderer
      component={component}
      theme={theme}
      store={{ handle: 'gabc', ownerWallet: 'GABC' }}
      products={[]}
      productsLoading={false}
      pages={[ABOUT]}
      basePath="/s/gabc"
      interactive={interactive}
    />,
  );

describe('PromoRailBlock', () => {
  test('the defaults render three example cards in a labelled region', () => {
    const { container } = renderBlock(createComponent('PROMO_RAIL', 'x', 0));
    expect(container.querySelectorAll('[data-row-card]')).toHaveLength(3);
    expect(screen.getByText('New arrivals')).toBeInTheDocument();
    expect(screen.getByText('Gift ideas')).toBeInTheDocument();
    expect(screen.getByRole('region', { name: 'Promotions' })).toBeInTheDocument();
    expect(screen.queryByRole('link')).not.toBeInTheDocument();
  });

  test('the region is named by the rail heading, which is shown', () => {
    renderBlock(rail([pc('a')], 'This week'));
    expect(screen.getByRole('heading', { name: 'This week' })).toBeInTheDocument();
    expect(screen.getByRole('region', { name: 'This week' })).toBeInTheDocument();
  });

  test('card headings are h2 when the rail has no heading, and h3 under a rail heading', () => {
    const { unmount } = renderBlock(rail([pc('a')], ''));
    expect(screen.getByRole('heading', { level: 2, name: 'Card a' })).toBeInTheDocument();
    unmount();
    renderBlock(rail([pc('a')], 'Deals'));
    expect(screen.getByRole('heading', { level: 2, name: 'Deals' })).toBeInTheDocument();
    expect(screen.getByRole('heading', { level: 3, name: 'Card a' })).toBeInTheDocument();
  });

  test('cards are tall (2:3), fixed in width, and snap in the row', () => {
    renderBlock(rail([pc('a')]));
    const card = screen.getByText('Card a').closest('[data-row-card]');
    expect(card).toHaveClass('w-64', 'shrink-0', 'snap-start', 'aspect-[2/3]');
  });

  test('a card with a link is one link named by the card\'s whole text, heading first', () => {
    renderBlock(rail([pc('a', { heading: 'Summer sale', subline: 'Up to half off', finePrint: 'Ends soon', link: { kind: 'page', pageId: 'about-id' } }), pc('b', { link: { kind: 'url', href: 'https://elsewhere.example.com/x' } })]));
    const links = screen.getAllByRole('link');
    expect(links).toHaveLength(2);
    expect(screen.getByRole('link', { name: /^Summer sale/ })).toHaveAttribute('href', '/s/gabc/about');
    const out = screen.getByRole('link', { name: /^Card b/ });
    expect(out).toHaveAttribute('href', 'https://elsewhere.example.com/x');
    expect(out).toHaveAttribute('rel', 'noopener noreferrer');
    expect(out).toHaveAttribute('target', '_blank');
    // The subline and fine print are inside the one link.
    expect(links[0]).toHaveTextContent('Up to half off');
    expect(links[0]).toHaveTextContent('Ends soon');
  });

  test('the focus ring is drawn inside the card, so it is never clipped or lost on the page background', () => {
    renderBlock(rail([pc('a', { link: { kind: 'page', pageId: 'about-id' } }), pc('b', { link: { kind: 'url', href: 'https://elsewhere.example.com' } })]));
    for (const link of screen.getAllByRole('link')) {
      expect(link).toHaveClass('focus-visible:outline', 'focus-visible:outline-2', 'focus-visible:outline-current', 'focus-visible:outline-offset-[-4px]');
      expect(link.className).not.toMatch(/outline-offset-2/);
    }
  });

  test('without a link it is not a link', () => {
    renderBlock(rail([pc('a')]));
    expect(screen.queryByRole('link')).not.toBeInTheDocument();
    expect(screen.getByText('Card a').closest('[data-row-card]')?.tagName).not.toBe('A');
  });

  test('an unresolvable or unsafe link leaves a static card', () => {
    const { container } = renderBlock(rail([pc('a', { link: { kind: 'page', pageId: 'gone' } }), pc('b', { link: { kind: 'url', href: 'javascript:alert(1)' } })]));
    expect(screen.queryByRole('link')).not.toBeInTheDocument();
    expect(container.querySelectorAll('[data-row-card]')).toHaveLength(2);
    expect(container.innerHTML).not.toContain('javascript:');
  });

  test('on the canvas cards do not navigate', () => {
    const { container } = renderBlock(rail([pc('a', { link: { kind: 'page', pageId: 'about-id' } })]), false);
    expect(screen.queryByRole('link')).not.toBeInTheDocument();
    expect(container.querySelector('a')).toBeNull();
    expect(screen.getByText('Card a')).toBeInTheDocument();
  });

  test('shows the heading, subline, image and fine print in that order, as literal text', () => {
    const { container } = renderBlock(rail([pc('a', { heading: '<b>Big</b>', subline: 'Sub <i>line</i>', finePrint: 'Terms * apply', imageUrl: 'https://images.example.com/a.png' })]));
    const card = container.querySelector('[data-row-card]') as HTMLElement;
    const text = ['<b>Big</b>', 'Sub <i>line</i>', 'Terms * apply'].map((t) => (screen.getByText(t), card.textContent?.indexOf(t) ?? -1));
    expect([...text].sort((x, y) => x - y)).toEqual(text);
    const img = card.querySelector('img');
    expect(img).toHaveAttribute('src', 'https://images.example.com/a.png');
    expect(img).toHaveAttribute('alt', '');
    expect(img).toHaveAttribute('loading', 'lazy');
    expect(card.querySelector('b')).toBeNull();
    const html = card.innerHTML;
    expect(html.indexOf('<img')).toBeGreaterThan(html.indexOf('Sub'));
    expect(html.indexOf('<img')).toBeLessThan(html.indexOf('Terms'));
  });

  test('text is readable on every example background and on an owner background such as #000000', () => {
    const { container, unmount } = renderBlock(createComponent('PROMO_RAIL', 'x', 0));
    const cards = Array.from(container.querySelectorAll<HTMLElement>('[data-row-card]'));
    expect(cards).toHaveLength(3);
    ['#e0f2fe', '#fef3c7', '#dcfce7'].forEach((bg, i) => {
      expect(cards[i].style.backgroundColor).not.toBe('');
      expect(cards[i].style.color).not.toBe('');
      expect(contrastRatio(bg, readableTextOn(bg))).toBeGreaterThanOrEqual(4.5);
    });
    unmount();
    for (const bg of ['#000000', '#7b7b7b', '#ffffff', '#1d4ed8']) {
      const { container: c, unmount: u } = renderBlock(rail([pc('a', { background: bg })]));
      const card = c.querySelector<HTMLElement>('[data-row-card]') as HTMLElement;
      const expected = readableTextOn(bg);
      const probe = document.createElement('i');
      probe.style.color = expected;
      expect(card.style.color).toBe(probe.style.color);
      expect(contrastRatio(bg, expected)).toBeGreaterThanOrEqual(4.5);
      u();
    }
  });

  test('a card without a background gets the safe default and readable text', () => {
    const { container } = renderBlock(rail([pc('a')]));
    const card = container.querySelector<HTMLElement>('[data-row-card]') as HTMLElement;
    const probe = document.createElement('i');
    probe.style.backgroundColor = '#f1f5f9';
    expect(card.style.backgroundColor).toBe(probe.style.backgroundColor);
    expect(contrastRatio('#f1f5f9', readableTextOn('#f1f5f9'))).toBeGreaterThanOrEqual(4.5);
  });

  test('an unsafe or failed image is omitted and the heading still shows', () => {
    const { container } = renderBlock(
      rail([pc('a', { imageUrl: 'javascript:alert(1)' }), pc('b', { imageUrl: 'data:image/png;base64,AAAA' }), pc('c', { imageUrl: 'https://images.example.com/c.png', background: '#fef3c7' })]),
    );
    expect(container.querySelectorAll('img')).toHaveLength(1);
    expect(container.innerHTML).not.toContain('javascript:');
    expect(container.innerHTML).not.toContain('data:image');
    fireEvent.error(container.querySelector('img') as HTMLElement);
    expect(container.querySelectorAll('img')).toHaveLength(0);
    expect(screen.getByText('Card c')).toBeInTheDocument();
    expect(container.querySelectorAll('[data-row-card]')).toHaveLength(3);
    const failed = screen.getByText('Card c').closest<HTMLElement>('[data-row-card]');
    expect(failed?.style.backgroundColor).not.toBe('');
  });

  test('a card with no heading, no image and no subline is skipped; an image alone keeps it', () => {
    const { container } = renderBlock(
      rail([pc('a', { heading: '  ' }), pc('b', { heading: '', finePrint: 'Only fine print' }), pc('c', { heading: '', imageUrl: 'https://images.example.com/c.png' }), pc('d', { heading: '', subline: 'Just a line' }), pc('e', { heading: '', imageUrl: 'javascript:1' })]),
    );
    expect(container.querySelectorAll('[data-row-card]')).toHaveLength(2);
    expect(screen.getByText('Just a line')).toBeInTheDocument();
    expect(screen.queryByText('Only fine print')).not.toBeInTheDocument();
  });

  test('a rail with no cards renders nothing on the storefront and a placeholder on the canvas', () => {
    const { container, unmount } = renderBlock(rail([], 'Hidden heading'));
    expect(container.firstElementChild).toBeEmptyDOMElement();
    expect(screen.queryByRole('heading')).not.toBeInTheDocument();
    unmount();
    const skipped = renderBlock(rail([pc('a', { heading: '' })]));
    expect(skipped.container.firstElementChild).toBeEmptyDOMElement();
    skipped.unmount();
    renderBlock(rail([]), false);
    expect(screen.getByText(/promo rail/i)).toBeInTheDocument();
  });
});

describe('promo rail settings', () => {
  const setup = (component: Rail, pages: StorePage[] = [ABOUT]) => {
    const onChange = jest.fn();
    render(<BlockSettings component={component} pages={pages} onChange={onChange} />);
    return onChange;
  };

  test('edit the rail heading and each field of a card', () => {
    const c = rail([pc('a'), pc('b', { background: '#e0f2fe' })]);
    const onChange = setup(c);
    fireEvent.change(screen.getByLabelText('Heading'), { target: { value: 'Deals' } });
    expect(onChange).toHaveBeenLastCalledWith({ ...c, props: { ...c.props, heading: 'Deals' } });
    const edit = (patch: Partial<PromoCard>) => expect(onChange).toHaveBeenLastCalledWith({ ...c, props: { ...c.props, cards: [c.props.cards[0], { ...c.props.cards[1], ...patch }] } });
    fireEvent.change(screen.getAllByLabelText('Card heading')[1], { target: { value: 'Hot' } });
    edit({ heading: 'Hot' });
    fireEvent.change(screen.getAllByLabelText('Subline')[1], { target: { value: 'Now' } });
    edit({ subline: 'Now' });
    fireEvent.change(screen.getAllByLabelText('Image address')[1], { target: { value: 'https://x.example.com/z.png' } });
    edit({ imageUrl: 'https://x.example.com/z.png' });
    fireEvent.change(screen.getAllByLabelText('Fine print')[1], { target: { value: 'Terms' } });
    edit({ finePrint: 'Terms' });
    fireEvent.change(screen.getAllByLabelText('Card background colour')[1], { target: { value: '#112233' } });
    edit({ background: '#112233' });
  });

  test('the list editor adds, removes and reorders cards', async () => {
    const c = rail([pc('a'), pc('b')]);
    const onChange = setup(c);
    await userEvent.click(screen.getByRole('button', { name: 'Add card' }));
    const added = { id: 'uuid-1', heading: '', subline: '', imageUrl: '', finePrint: '', background: null, link: null };
    expect(onChange).toHaveBeenLastCalledWith({ ...c, props: { ...c.props, cards: [...c.props.cards, added] } });
    await userEvent.click(screen.getByRole('button', { name: 'Remove card 1' }));
    expect(onChange).toHaveBeenLastCalledWith({ ...c, props: { ...c.props, cards: [c.props.cards[1]] } });
    screen.getByRole('button', { name: 'Drag to reorder card 1' }).focus();
    await userEvent.keyboard(' {ArrowDown} ');
    expect(onChange).toHaveBeenLastCalledWith({ ...c, props: { ...c.props, cards: [c.props.cards[1], c.props.cards[0]] } });
  });

  test('add disables at 8 cards', () => {
    setup(rail(Array.from({ length: 8 }, (_, i) => pc(`c${i}`))));
    expect(screen.getByRole('button', { name: 'Add card' })).toBeDisabled();
    expect(screen.getByText('Limit of 8 reached')).toBeVisible();
  });

  test('a card background that is not a hex colour shows the hint and is not reported', async () => {
    const c = rail([pc('a', { background: '#e0f2fe' })]);
    const onChange = setup(c);
    const field = screen.getByLabelText('Card background colour');
    onChange.mockClear();
    await userEvent.clear(field);
    expect(onChange).toHaveBeenLastCalledWith({ ...c, props: { ...c.props, cards: [{ ...c.props.cards[0], background: null }] } });
    onChange.mockClear();
    await userEvent.type(field, 'red');
    expect(onChange).not.toHaveBeenCalled();
    expect(field).toHaveAttribute('aria-invalid', 'true');
    expect(screen.getByRole('alert')).toHaveTextContent('Enter a colour like #1a2b3c.');
    expect(field).toHaveAccessibleDescription('Enter a colour like #1a2b3c.');
  });

  test('the picker and Clear set and remove a card background', async () => {
    const c = rail([pc('a', { background: '#e0f2fe' })]);
    const onChange = setup(c);
    fireEvent.change(screen.getByLabelText('Card background colour picker'), { target: { value: '#00ff00' } });
    expect(onChange).toHaveBeenLastCalledWith({ ...c, props: { ...c.props, cards: [{ ...c.props.cards[0], background: '#00ff00' }] } });
    await userEvent.click(screen.getByRole('button', { name: 'Clear card background colour' }));
    expect(onChange).toHaveBeenLastCalledWith({ ...c, props: { ...c.props, cards: [{ ...c.props.cards[0], background: null }] } });
  });

  test('a card link is chosen with the link picker', async () => {
    const c = rail([pc('a')]);
    const onChange = setup(c);
    await userEvent.click(screen.getByRole('combobox', { name: 'Link' }));
    await userEvent.click(await screen.findByRole('option', { name: 'About' }));
    expect(onChange).toHaveBeenLastCalledWith({ ...c, props: { ...c.props, cards: [{ ...c.props.cards[0], link: { kind: 'page', pageId: 'about-id' } }] } });
  });

  test('an unsafe image address is marked invalid once the field is left', () => {
    setup(rail([pc('a', { imageUrl: 'javascript:alert(1)' })]));
    const field = screen.getByLabelText('Image address');
    expect(field).toHaveAttribute('aria-invalid', 'true');
    fireEvent.blur(field);
    expect(screen.getByRole('alert')).toHaveTextContent('https://');
  });
});
