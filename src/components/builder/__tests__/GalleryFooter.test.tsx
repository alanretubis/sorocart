import { fireEvent, render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { BlockSettings } from '@/components/builder/BlockSettings';
import { ComponentRenderer } from '@/components/builder/ComponentRenderer';
import { THEME_PRESETS } from '@/lib/themePresets';
import { FooterColumn, FooterLink, GalleryImage, StoreComponent, StorePage } from '@/types/store';

const theme = THEME_PRESETS[0].theme;

let uuid = 0;
beforeEach(() => {
  uuid = 0;
  Object.defineProperty(globalThis, 'crypto', { value: { randomUUID: () => `uuid-${++uuid}` }, configurable: true });
});

const ABOUT: StorePage = { id: 'about-id', title: 'About', slug: 'about', components: [] };

const renderBlock = (component: StoreComponent, interactive = true, pages: StorePage[] = [ABOUT]) =>
  render(
    <ComponentRenderer
      component={component}
      theme={theme}
      store={{ handle: 'gabc', ownerWallet: 'GABC' }}
      products={[]}
      productsLoading={false}
      pages={pages}
      basePath="/s/gabc"
      interactive={interactive}
    />,
  );

type Of<T extends StoreComponent['type']> = Extract<StoreComponent, { type: T }>;
const gi = (id: string, extra: Partial<GalleryImage> = {}): GalleryImage => ({ id, imageUrl: `https://images.example.com/${id}.png`, alt: `Photo ${id}`, ...extra });
const gallery = (images: GalleryImage[], columns: 2 | 3 | 4 = 3, heading = 'Lookbook'): Of<'GALLERY'> => ({
  id: 'g1',
  position: 0,
  type: 'GALLERY',
  props: { heading, images, columns },
});
const fl = (id: string, extra: Partial<FooterLink> = {}): FooterLink => ({ id, label: `Link ${id}`, target: { kind: 'page', pageId: 'about-id' }, ...extra });
const fc = (id: string, links: FooterLink[] = [fl(`${id}-l`)], heading = `Col ${id}`): FooterColumn => ({ id, heading, links });
const footer = (columns: FooterColumn[], copyright = '', backToTop = true): Of<'FOOTER'> => ({
  id: 'f1',
  position: 0,
  type: 'FOOTER',
  props: { columns, copyright, backToTop },
});

describe('GalleryBlock', () => {
  test('renders a lazy image per safe address, in order, with its alt text', () => {
    const { container } = renderBlock(gallery([gi('a'), gi('b')]));
    const imgs = container.querySelectorAll('img');
    expect(imgs).toHaveLength(2);
    expect(imgs[0]).toHaveAttribute('src', 'https://images.example.com/a.png');
    expect(imgs[0]).toHaveAttribute('alt', 'Photo a');
    expect(imgs[0]).toHaveAttribute('loading', 'lazy');
    expect(screen.getByRole('heading', { name: 'Lookbook' })).toBeInTheDocument();
  });

  test.each([
    [2, ['grid-cols-1', 'sm:grid-cols-2']],
    [3, ['grid-cols-2', 'md:grid-cols-3']],
    [4, ['grid-cols-2', 'md:grid-cols-4']],
  ] as const)('is a responsive %i-column grid', (columns, classes) => {
    const { container } = renderBlock(gallery([gi('a')], columns));
    expect(container.querySelector('ul')).toHaveClass('grid', ...classes);
  });

  test('skips an unsafe or empty address and does not render it at all', () => {
    const { container } = renderBlock(gallery([gi('a', { imageUrl: 'javascript:alert(1)' }), gi('b', { imageUrl: 'data:image/png;base64,AAAA' }), gi('c', { imageUrl: '' }), gi('d')]));
    const imgs = container.querySelectorAll('img');
    expect(imgs).toHaveLength(1);
    expect(imgs[0]).toHaveAttribute('src', 'https://images.example.com/d.png');
    expect(container.innerHTML).not.toContain('javascript:');
    expect(container.innerHTML).not.toContain('data:image');
  });

  test('an image that fails to load shows its alt text in a box, and the others stay', () => {
    const { container } = renderBlock(gallery([gi('a'), gi('b', { alt: 'Broken one' })]));
    fireEvent.error(container.querySelectorAll('img')[1]);
    expect(container.querySelectorAll('img')).toHaveLength(1);
    expect(screen.getByText('Broken one')).toBeInTheDocument();
  });

  test('a failed image without alt text says it is unavailable', () => {
    const { container } = renderBlock(gallery([gi('a', { alt: '' })]));
    fireEvent.error(container.querySelector('img') as HTMLElement);
    expect(screen.getByText('Image unavailable')).toBeInTheDocument();
  });

  test('owner text stays literal', () => {
    renderBlock(gallery([gi('a', { alt: '<b>x</b>' })], 3, '<i>h</i>'));
    expect(screen.getByRole('img', { name: '<b>x</b>' })).toBeInTheDocument();
    expect(screen.getByRole('heading', { name: '<i>h</i>' })).toBeInTheDocument();
  });

  test('gallery with no usable image renders nothing on the storefront and a placeholder on the canvas', () => {
    const { container, unmount } = renderBlock(gallery([gi('a', { imageUrl: '' }), gi('b', { imageUrl: 'javascript:1' })]));
    expect(container.firstElementChild).toBeEmptyDOMElement();
    unmount();
    renderBlock(gallery([]), false);
    expect(screen.getByText(/add images/i)).toBeInTheDocument();
  });
});

describe('FooterBlock', () => {
  const book = (name: string) => screen.getByRole('link', { name });

  test('renders columns of links, resolving pages and outside addresses', () => {
    renderBlock(
      footer([
        fc('c1', [fl('a', { label: 'About us' }), fl('b', { label: 'Home', target: { kind: 'page', pageId: 'home' } })], 'Shop'),
        fc('c2', [fl('c', { label: 'Elsewhere', target: { kind: 'url', href: 'https://elsewhere.example.com' } })], 'Help'),
      ]),
    );
    expect(screen.getByRole('heading', { name: 'Shop' })).toBeInTheDocument();
    expect(screen.getByRole('heading', { name: 'Help' })).toBeInTheDocument();
    expect(book('About us')).toHaveAttribute('href', '/s/gabc/about');
    expect(book('Home')).toHaveAttribute('href', '/s/gabc');
    expect(book('Elsewhere')).toHaveAttribute('href', 'https://elsewhere.example.com');
    expect(book('Elsewhere')).toHaveAttribute('rel', 'noopener noreferrer');
    expect(book('About us')).not.toHaveAttribute('rel');
  });

  test('skips unlabelled links, unresolvable targets, and columns with nothing usable and no heading', () => {
    renderBlock(
      footer([
        fc('c1', [fl('a', { label: '  ' }), fl('b', { label: 'Gone', target: { kind: 'page', pageId: 'removed' } }), fl('c', { label: 'Bad', target: { kind: 'url', href: 'javascript:alert(1)' } }), fl('d', { label: 'Fine' })], 'Shop'),
        fc('c2', [fl('e', { label: 'Lost', target: { kind: 'page', pageId: 'removed' } })], ''),
      ]),
    );
    expect(screen.getAllByRole('link').map((a) => a.textContent)).toEqual(['Fine']);
    expect(screen.getAllByRole('list')).toHaveLength(1);
    expect(screen.queryByText('Lost')).toBeNull();
  });

  test('shows the copyright as literal text', () => {
    renderBlock(footer([fc('c1')], '(c) <b>Shop</b>'));
    expect(screen.getByText('(c) <b>Shop</b>')).toBeInTheDocument();
  });

  test('footer with no links, copyright or columns renders nothing on the storefront', () => {
    const { container, unmount } = renderBlock(footer([fc('c1', [fl('a', { label: '' })], '')], '  ', true));
    expect(container.firstElementChild).toBeEmptyDOMElement();
    unmount();
    const empty = renderBlock(footer([], '', true));
    expect(empty.container.firstElementChild).toBeEmptyDOMElement();
    empty.unmount();
    renderBlock(footer([]), false);
    expect(screen.getByText(/add columns/i)).toBeInTheDocument();
  });

  test('a copyright alone is enough to show the footer', () => {
    renderBlock(footer([], 'All rights reserved', false));
    expect(screen.getByText('All rights reserved')).toBeInTheDocument();
  });

  test('Back to top is a real button, not a link, and scrolls to the top', async () => {
    const scrollTo = jest.fn();
    Object.defineProperty(window, 'scrollTo', { value: scrollTo, configurable: true });
    Object.defineProperty(window, 'matchMedia', { value: (q: string) => ({ matches: false, media: q, addEventListener: jest.fn(), removeEventListener: jest.fn() }), configurable: true });
    renderBlock(footer([fc('c1')]));
    const button = screen.getByRole('button', { name: 'Back to top' });
    expect(button.tagName).toBe('BUTTON');
    expect(button).toHaveAttribute('type', 'button');
    expect(screen.queryByRole('link', { name: 'Back to top' })).toBeNull();
    await userEvent.click(button);
    expect(scrollTo).toHaveBeenLastCalledWith({ top: 0, behavior: 'smooth' });
    button.focus();
    await userEvent.keyboard('{Enter}');
    expect(scrollTo).toHaveBeenCalledTimes(2);
    await userEvent.keyboard(' ');
    expect(scrollTo).toHaveBeenCalledTimes(3);
  });

  test('Back to top scrolls instantly under reduced motion', async () => {
    const scrollTo = jest.fn();
    Object.defineProperty(window, 'scrollTo', { value: scrollTo, configurable: true });
    Object.defineProperty(window, 'matchMedia', {
      value: (q: string) => ({ matches: q === '(prefers-reduced-motion: reduce)', media: q, addEventListener: jest.fn(), removeEventListener: jest.fn() }),
      configurable: true,
    });
    renderBlock(footer([fc('c1')]));
    await userEvent.click(screen.getByRole('button', { name: 'Back to top' }));
    expect(scrollTo).toHaveBeenLastCalledWith({ top: 0, behavior: 'auto' });
  });

  test('no Back to top when it is off, and none on the canvas', () => {
    const { unmount } = renderBlock(footer([fc('c1')], '', false));
    expect(screen.queryByText('Back to top')).toBeNull();
    unmount();
    renderBlock(footer([fc('c1')]), false);
    expect(screen.queryByRole('button', { name: 'Back to top' })).toBeNull();
    expect(screen.getByText('Back to top')).toBeInTheDocument();
  });
});

describe('gallery settings', () => {
  const setup = (component: StoreComponent) => {
    const onChange = jest.fn();
    render(<BlockSettings component={component} pages={[ABOUT]} onChange={onChange} />);
    return onChange;
  };

  test('edit heading, columns, address and alt; add, remove and reorder', async () => {
    const c = gallery([gi('a'), gi('b')]);
    const onChange = setup(c);
    fireEvent.change(screen.getByLabelText('Heading'), { target: { value: 'New' } });
    expect(onChange).toHaveBeenLastCalledWith({ ...c, props: { ...c.props, heading: 'New' } });
    await userEvent.click(screen.getByRole('combobox', { name: 'Columns' }));
    await userEvent.click(await screen.findByRole('option', { name: '4 columns' }));
    expect(onChange).toHaveBeenLastCalledWith({ ...c, props: { ...c.props, columns: 4 } });
    fireEvent.change(screen.getAllByLabelText('Image address')[1], { target: { value: 'https://x.example.com/z.png' } });
    expect(onChange).toHaveBeenLastCalledWith({ ...c, props: { ...c.props, images: [c.props.images[0], { ...c.props.images[1], imageUrl: 'https://x.example.com/z.png' }] } });
    fireEvent.change(screen.getAllByLabelText('Alt text')[0], { target: { value: 'Hi' } });
    expect(onChange).toHaveBeenLastCalledWith({ ...c, props: { ...c.props, images: [{ ...c.props.images[0], alt: 'Hi' }, c.props.images[1]] } });
    await userEvent.click(screen.getByRole('button', { name: 'Add image' }));
    expect(onChange).toHaveBeenLastCalledWith({ ...c, props: { ...c.props, images: [...c.props.images, { id: 'uuid-1', imageUrl: '', alt: '' }] } });
    await userEvent.click(screen.getByRole('button', { name: 'Remove image 1' }));
    expect(onChange).toHaveBeenLastCalledWith({ ...c, props: { ...c.props, images: [c.props.images[1]] } });
    screen.getByRole('button', { name: 'Drag to reorder image 1' }).focus();
    await userEvent.keyboard(' {ArrowDown} ');
    expect(onChange).toHaveBeenLastCalledWith({ ...c, props: { ...c.props, images: [c.props.images[1], c.props.images[0]] } });
  });

  test('add disables at 12 images', () => {
    setup(gallery(Array.from({ length: 12 }, (_, i) => gi(`i${i}`))));
    expect(screen.getByRole('button', { name: 'Add image' })).toBeDisabled();
    expect(screen.getByText('Limit of 12 reached')).toBeVisible();
  });

  test('an unsafe address is marked invalid once the field is left', () => {
    setup(gallery([gi('a', { imageUrl: 'javascript:alert(1)' })]));
    const field = screen.getByLabelText('Image address');
    expect(field).toHaveAttribute('aria-invalid', 'true');
    fireEvent.blur(field);
    expect(screen.getByRole('alert')).toHaveTextContent('https://');
  });
});

describe('footer settings', () => {
  const setup = (component: StoreComponent) => {
    const onChange = jest.fn();
    render(<BlockSettings component={component} pages={[ABOUT]} onChange={onChange} />);
    return onChange;
  };
  const withLinks = () => footer([fc('c1', [fl('a'), fl('b')], 'Shop'), fc('c2', [fl('c')], 'Help')], '(c) Shop');

  test('edit copyright and the Back to top switch', async () => {
    const c = withLinks();
    const onChange = setup(c);
    fireEvent.change(screen.getByLabelText('Copyright'), { target: { value: 'Mine' } });
    expect(onChange).toHaveBeenLastCalledWith({ ...c, props: { ...c.props, copyright: 'Mine' } });
    await userEvent.click(screen.getByRole('switch', { name: 'Show a Back to top button' }));
    expect(onChange).toHaveBeenLastCalledWith({ ...c, props: { ...c.props, backToTop: false } });
  });

  test('columns: edit a heading, add, remove and reorder', async () => {
    const c = withLinks();
    const onChange = setup(c);
    fireEvent.change(screen.getAllByLabelText('Column heading')[1], { target: { value: 'Support' } });
    expect(onChange).toHaveBeenLastCalledWith({ ...c, props: { ...c.props, columns: [c.props.columns[0], { ...c.props.columns[1], heading: 'Support' }] } });
    await userEvent.click(screen.getByRole('button', { name: 'Add column' }));
    expect(onChange).toHaveBeenLastCalledWith({ ...c, props: { ...c.props, columns: [...c.props.columns, { id: 'uuid-1', heading: '', links: [] }] } });
    await userEvent.click(screen.getByRole('button', { name: 'Remove column 1' }));
    expect(onChange).toHaveBeenLastCalledWith({ ...c, props: { ...c.props, columns: [c.props.columns[1]] } });
    screen.getByRole('button', { name: 'Drag to reorder column 1' }).focus();
    await userEvent.keyboard(' {ArrowDown} ');
    expect(onChange).toHaveBeenLastCalledWith({ ...c, props: { ...c.props, columns: [c.props.columns[1], c.props.columns[0]] } });
  });

  test("a column's links are edited through a second item list inside that column", async () => {
    const c = withLinks();
    const onChange = setup(c);
    const col1 = screen.getByRole('group', { name: 'column 1' });
    fireEvent.change(within(col1).getAllByLabelText('Link label')[1], { target: { value: 'Returns' } });
    expect(onChange).toHaveBeenLastCalledWith({
      ...c,
      props: { ...c.props, columns: [{ ...c.props.columns[0], links: [c.props.columns[0].links[0], { ...c.props.columns[0].links[1], label: 'Returns' }] }, c.props.columns[1]] },
    });
    await userEvent.click(within(col1).getByRole('button', { name: 'Add link to column 1' }));
    expect(onChange).toHaveBeenLastCalledWith({
      ...c,
      props: {
        ...c.props,
        columns: [{ ...c.props.columns[0], links: [...c.props.columns[0].links, { id: 'uuid-1', label: '', target: { kind: 'page', pageId: 'home' } }] }, c.props.columns[1]],
      },
    });
    const col2 = screen.getByRole('group', { name: 'column 2' });
    await userEvent.click(within(col2).getByRole('button', { name: 'Remove column 2 link 1' }));
    expect(onChange).toHaveBeenLastCalledWith({ ...c, props: { ...c.props, columns: [c.props.columns[0], { ...c.props.columns[1], links: [] }] } });
  });

  test('an Outside address that is empty or unsafe says the link still points to its previous target', async () => {
    const c = footer([fc('c1', [fl('a', { target: { kind: 'page', pageId: 'home' } })], 'Shop')]);
    const onChange = setup(c);
    await userEvent.click(screen.getByRole('combobox', { name: 'Link' }));
    await userEvent.click(await screen.findByRole('option', { name: 'Outside address' }));
    expect(screen.getByText(/Enter an address; until then this link points to Home/)).toBeInTheDocument();
    fireEvent.change(screen.getByLabelText('Address'), { target: { value: 'javascript:alert(1)' } });
    expect(screen.getByText(/Enter an address; until then this link points to Home/)).toBeInTheDocument();
    expect(JSON.stringify(onChange.mock.calls)).not.toMatch(/javascript/);
  });

  test("a link's target is chosen with the link picker", async () => {
    const c = footer([fc('c1', [fl('a', { target: { kind: 'page', pageId: 'home' } })], 'Shop')]);
    const onChange = setup(c);
    await userEvent.click(screen.getByRole('combobox', { name: 'Link' }));
    await userEvent.click(await screen.findByRole('option', { name: 'About' }));
    expect(onChange).toHaveBeenLastCalledWith({
      ...c,
      props: { ...c.props, columns: [{ ...c.props.columns[0], links: [{ ...c.props.columns[0].links[0], target: { kind: 'page', pageId: 'about-id' } }] }] },
    });
  });

  test('add link disables at 6 links and add column at 4 columns', () => {
    const six = Array.from({ length: 6 }, (_, i) => fl(`l${i}`));
    const { unmount } = render(<BlockSettings component={footer([fc('c1', six)])} pages={[ABOUT]} onChange={jest.fn()} />);
    expect(screen.getByRole('button', { name: 'Add link to column 1' })).toBeDisabled();
    unmount();
    render(<BlockSettings component={footer(Array.from({ length: 4 }, (_, i) => fc(`c${i}`)))} pages={[ABOUT]} onChange={jest.fn()} />);
    expect(screen.getByRole('button', { name: 'Add column' })).toBeDisabled();
  });
});
